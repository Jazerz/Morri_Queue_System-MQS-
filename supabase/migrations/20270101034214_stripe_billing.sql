begin;
create table public.stripe_customers(
 workspace_id uuid primary key references public.workspaces, customer_id text not null unique,
 created_at timestamptz not null default now(),unique(workspace_id,customer_id)
);
-- Immutable price snapshot. Retain the original price for renewals even after catalog changes.
create table public.billing_orders(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces,
 customer_id text not null,foreign key(workspace_id,customer_id) references public.stripe_customers(workspace_id,customer_id),
 plan text not null references public.subscription_plans check(plan in ('monthly','yearly')),
 method text not null check(method in ('card','promptpay')),
 amount integer not null check(amount>0), price_id text not null,
 provider_id text unique, subscription_id text unique,
 status text not null default 'pending' check(status in ('pending','paid','failed','expired')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(id,workspace_id)
);
create unique index one_open_order on public.billing_orders(workspace_id) where status='pending';
alter table public.subscriptions add foreign key(stripe_order,workspace_id) references public.billing_orders(id,workspace_id);
create table public.payments(
 reference text primary key, workspace_id uuid not null references public.workspaces, order_id uuid not null,
 foreign key(order_id,workspace_id) references public.billing_orders(id,workspace_id),
 plan text not null references public.subscription_plans, method text not null check(method in ('card','promptpay')),
 amount integer not null check(amount>0), currency text not null default 'thb' check(currency='thb'),
 status text not null check(status in ('pending','failed','paid','expired')), paid_at timestamptz, receipt_url text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index payment_history on public.payments(workspace_id,created_at desc);
create unique index one_qr_payment on public.payments(order_id) where method='promptpay';
create table public.stripe_webhook_events(
 event_id text primary key, kind text not null, stripe_created bigint not null, order_id uuid references public.billing_orders,
 reference text, needs_review boolean not null default false,created_at timestamptz not null default now()
);
do $$declare t text;begin
 foreach t in array array['stripe_customers','payments','billing_orders','stripe_webhook_events'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end$$;
grant select on public.payments to authenticated;
create policy billing_history on public.payments for select to authenticated
 using(workspace_id=(select mqs_private.shop()) and (select mqs_private.owner()));

create function public.reserve_checkout(w uuid,actor uuid,customer text,selected text,channel text,satang integer,price text)
returns public.billing_orders language plpgsql security invoker set search_path='' as $$
declare s public.subscriptions; o public.billing_orders;
begin
 select * into strict s from public.subscriptions where workspace_id=w for update;
 if not exists(select 1 from public.admin_members where workspace_id=w and user_id=actor and active and role='owner')
 or s.plan='legacy' or (s.stripe_subscription_id is not null and coalesce(s.stripe_status,'') not in ('canceled','incomplete_expired'))
 or (s.plan<>'trial' and s.expires_at>now() and (channel='card' or s.plan<>selected))
 then raise exception 'INELIGIBLE'; end if;
 select * into o from public.billing_orders where workspace_id=w and status='pending';
 if found then
   if o.plan<>selected or o.method<>channel or o.price_id<>price or o.amount<>satang then raise exception 'OPEN_ORDER'; end if;
   return o;
 end if;
 if exists(select 1 from public.billing_orders where workspace_id=w and status='paid' and updated_at>now()-interval '1 minute')
 then raise exception 'JUST_PAID'; end if;
 insert into public.billing_orders(workspace_id,customer_id,plan,method,amount,price_id)
 values(w,customer,selected,channel,satang,price) returning * into o;
 return o;
end$$;
grant select on public.admin_members to service_role;
grant update on public.subscriptions to service_role;

-- Called only after verifying the signature and fetching the authoritative Stripe object.
-- Lock in reservation order. Event and financial effects commit or roll back together.
create function public.apply_billing_event(e jsonb) returns void language plpgsql security invoker
 set search_path='' set timezone='Asia/Bangkok' as $$
declare
 s public.subscriptions; o public.billing_orders; event_time bigint:=(e->>'time')::bigint;
 kind text:=e->>'kind'; ref text:=e->>'ref'; outcome text:=e->>'outcome';
 paid timestamptz:=(e->>'paid')::timestamptz; since_at timestamptz; until_at timestamptz;
 sub text:=e->>'subscription'; raw text:=e->>'raw'; current_card boolean;
begin
 insert into public.stripe_webhook_events(event_id,kind,stripe_created,order_id,reference,needs_review)
 values(e->>'event',kind,event_time,(e->>'order')::uuid,ref,outcome='review') on conflict do nothing;
 if not found or outcome='review' then return; end if;
 select * into strict s from public.subscriptions where workspace_id=(e->>'workspace')::uuid for update;
 select * into strict o from public.billing_orders where id=(e->>'order')::uuid and workspace_id=s.workspace_id for update;
 if o.customer_id is distinct from e->>'customer' or o.plan is distinct from e->>'plan'
 or o.method is distinct from e->>'method' or o.price_id is distinct from e->>'price'
 or o.amount is distinct from (e->>'amount')::integer or 'thb' is distinct from e->>'currency'
 or s.plan='legacy' then raise exception 'INVALID_ORDER'; end if;
 if o.method='promptpay' or kind like 'checkout.session.%' then
  if o.provider_id is distinct from ref then raise exception 'WRONG_PROVIDER'; end if;
 end if;
 if o.method='card' then
  if sub is null then
    if outcome='expired' and o.status='pending' and o.subscription_id is null then
      update public.billing_orders set status='expired',updated_at=now() where id=o.id;
    end if;
    return;
  end if;
  if o.subscription_id is not null and o.subscription_id<>sub then raise exception 'WRONG_SUBSCRIPTION'; end if;
  update public.billing_orders set subscription_id=sub where id=o.id;
  current_card:=s.stripe_order=o.id or s.stripe_order is null or
    exists(select 1 from public.billing_orders where id=s.stripe_order and created_at<o.created_at);
  if current_card and (s.stripe_order is distinct from o.id or event_time>=coalesce(s.stripe_event_at,0))
    and not (s.stripe_order is not distinct from o.id and coalesce(s.stripe_status,'') in ('canceled','incomplete_expired') and raw not in ('canceled','incomplete_expired')) then
    update public.subscriptions set stripe_order=o.id,stripe_subscription_id=sub,stripe_status=raw,
      stripe_event_at=event_time,auto_renew=(e->>'renew')::boolean,next_billing_at=(e->>'next')::timestamptz,
      status=case when plan='trial' or method='promptpay' then status
        when raw in ('canceled','incomplete_expired') then 'canceled'
        when raw in ('past_due','unpaid') then 'past_due' else status end,updated_at=now()
      where workspace_id=s.workspace_id;
  end if;
  if raw in ('canceled','incomplete_expired') and o.status='pending' then
    update public.billing_orders set status='failed',updated_at=now() where id=o.id;
  end if;
  if kind not in ('invoice.paid','invoice.payment_failed') then return; end if;
 end if;
 if outcome not in ('paid','failed','expired') then return; end if;
 insert into public.payments(reference,workspace_id,order_id,plan,method,amount,status,paid_at,receipt_url)
 values(ref,o.workspace_id,o.id,o.plan,o.method,o.amount,outcome,paid,e->>'receipt')
 on conflict(reference) do update set status=excluded.status,paid_at=excluded.paid_at,receipt_url=excluded.receipt_url,updated_at=now()
 where public.payments.status<>'paid' and public.payments.order_id=o.id;
 if not found then return; end if;
 if outcome<>'paid' then
   if o.method='promptpay' and o.status='pending' then
     update public.billing_orders set status=outcome,updated_at=now() where id=o.id;
   end if;
   return;
 end if;
 if paid is null then raise exception 'PAYMENT_DATE_REQUIRED'; end if;
 update public.billing_orders set status='paid',updated_at=now() where id=o.id and status<>'paid';
 if o.method='promptpay' then
   if o.status='paid' then return; end if;
   since_at:=case when s.plan=o.plan and s.expires_at>paid then s.expires_at else paid end;
   until_at:=since_at+make_interval(months=>(select months from public.subscription_plans where code=o.plan));
   if since_at>paid then since_at:=s.starts_at; end if;
 else
   since_at:=(e->>'start')::timestamptz; until_at:=(e->>'end')::timestamptz;
   if since_at is null or until_at is null or since_at>=until_at then raise exception 'INVALID_PERIOD'; end if;
   if not current_card or (s.plan<>'trial' and s.expires_at>=until_at) then return; end if;
 end if;
 update public.subscriptions set plan=o.plan,method=o.method,starts_at=since_at,expires_at=until_at,
  status=case when o.method='card' and stripe_status='canceled' then 'canceled'
              when o.method='card' and stripe_status in ('past_due','unpaid') then 'past_due' else 'active' end,
  updated_at=now() where workspace_id=o.workspace_id;
end$$;
revoke all on function public.reserve_checkout(uuid,uuid,text,text,text,integer,text),public.apply_billing_event(jsonb) from public,anon,authenticated;
grant execute on function public.reserve_checkout(uuid,uuid,text,text,text,integer,text),public.apply_billing_event(jsonb) to service_role;
commit;
