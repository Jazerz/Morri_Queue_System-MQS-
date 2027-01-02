begin;

-- Pro keeps existing identifiers so old orders and webhook metadata remain valid.
insert into public.subscription_plans(code,months) values ('max_monthly',1),('max_yearly',12);
alter table public.billing_orders drop constraint billing_orders_plan_check,
 add constraint billing_orders_plan_check check(plan in ('monthly','yearly','max_monthly','max_yearly'));

-- Serialize activation and order reservation on the same subscription row.
-- A pending Pro purchase caps activations even before the trial ends.
create function mqs_private.enforce_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  w uuid := new.workspace_id;
  current_plan text;
  pro boolean;
  camera_cap int;
  team_cap int;
begin
  if tg_table_name <> 'billing_orders' then
    if not new.active then return new; end if;
    if tg_op='UPDATE' and old.active and old.workspace_id=w then return new; end if;
  end if;
  select plan into current_plan from public.subscriptions where workspace_id=w for no key update;
  -- The first owner is created before the subscription in activate_trial.
  if current_plan is null and tg_table_name='admin_members' then
    if new.role='owner' and (select count(*) from public.admin_members where workspace_id=w)=1 then return new; end if;
  end if;
  if current_plan is null then raise exception 'PLAN_REQUIRED'; end if;
  if current_plan='legacy' then return new; end if;
  if tg_table_name='billing_orders' then
    pro := new.plan in ('monthly','yearly');
  else
    pro := current_plan in ('monthly','yearly') or exists(
      select 1 from public.billing_orders where workspace_id=w and status='pending' and plan in ('monthly','yearly'));
  end if;
  camera_cap := case when pro then 10 else 50 end;
  team_cap := case when pro then 2 else 8 end;
  if (select count(*) from public.camera_units where workspace_id=w and active)>camera_cap then
    if tg_table_name='billing_orders' then raise exception 'PLAN_CAPACITY'; end if;
    raise exception 'CAMERA_LIMIT';
  end if;
  if (select count(*) from public.admin_members where workspace_id=w and active)>team_cap then
    if tg_table_name='billing_orders' then raise exception 'PLAN_CAPACITY'; end if;
    raise exception 'MEMBER_LIMIT';
  end if;
  return new;
end $$;
revoke all on function mqs_private.enforce_capacity() from public,anon,authenticated;
create trigger camera_capacity after insert or update of active,workspace_id on public.camera_units
 for each row execute function mqs_private.enforce_capacity();
create trigger team_capacity after insert or update of active,workspace_id on public.admin_members
 for each row execute function mqs_private.enforce_capacity();
create trigger order_capacity after insert on public.billing_orders
 for each row execute function mqs_private.enforce_capacity();

-- Owners can prepare for Pro even after expiry. No general inventory access,
-- deletion, ownership changes, or reactivation through this function.
create function mqs_private.plan_usage(disable_cameras uuid[],disable_members uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  w uuid := mqs_private.shop();
  sub public.subscriptions;
begin
  if w is null or not mqs_private.owner() then raise exception 'OWNER_REQUIRED'; end if;
  select * into strict sub from public.subscriptions where workspace_id=w for no key update;
  if cardinality(disable_cameras)>0 or cardinality(disable_members)>0 then
    if sub.plan not in ('trial','max_monthly','max_yearly') then raise exception 'INVALID_PLAN'; end if;
    update public.camera_units set active=false where workspace_id=w and active and id=any(disable_cameras);
    update public.admin_members set active=false where workspace_id=w and active and role='admin' and user_id=any(disable_members);
  end if;
  return jsonb_build_object(
    'cameras',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',code) order by code)
      from public.camera_units where workspace_id=w and active),'[]'::jsonb),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'label',display_name,'owner',role='owner') order by role desc,display_name)
      from public.admin_members where workspace_id=w and active),'[]'::jsonb),
    'pendingPro',exists(select 1 from public.billing_orders where workspace_id=w and status='pending' and plan in ('monthly','yearly')));
end $$;
create function public.plan_usage(disable_cameras uuid[] default '{}',disable_members uuid[] default '{}') returns jsonb
language sql security invoker set search_path='' as $$
  select mqs_private.plan_usage(disable_cameras,disable_members)
$$;
revoke all on function mqs_private.plan_usage(uuid[],uuid[]),public.plan_usage(uuid[],uuid[]) from public,anon;
grant execute on function mqs_private.plan_usage(uuid[],uuid[]),public.plan_usage(uuid[],uuid[]) to authenticated;

create policy max_demand on public.lost_demands as restrictive for all to authenticated
 using (exists(select 1 from public.subscriptions s where s.workspace_id=lost_demands.workspace_id
   and s.plan in ('trial','legacy','max_monthly','max_yearly')))
 with check (exists(select 1 from public.subscriptions s where s.workspace_id=lost_demands.workspace_id
   and s.plan in ('trial','legacy','max_monthly','max_yearly')));

-- Enforce scheduled EMS eligibility before claiming quota. Manual requests
-- stay scoped to the caller's shop for both tiers.
create or replace function public.claim_tracking(target uuid, scheduled boolean, daily_cap integer, shop_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  ctrl public.tracking_control;
  day_th date := (now() at time zone 'Asia/Bangkok')::date;
  remaining integer;
  batch jsonb;
  ids uuid[];
  ticket uuid := gen_random_uuid();
begin
  select * into ctrl from public.tracking_control for update;
  if ctrl.available_at>now() then return jsonb_build_object('reason','busy'); end if;
  if ctrl.quota_day is distinct from day_th then ctrl.used:=0; ctrl.provider_limit:=null; end if;
  remaining := least(1000,least(daily_cap,ctrl.provider_limit)-ctrl.used);
  if remaining<=0 then return jsonb_build_object('reason','quota'); end if;
  select jsonb_agg(to_jsonb(q)),array_agg(q.id) into batch,ids from (
    select s.id,s.tracking_number from public.booking_shipments s join public.bookings b on b.id=s.booking_id
    where (scheduled or s.workspace_id=shop_id)
      and exists(select 1 from public.subscriptions sub where sub.workspace_id=s.workspace_id
        and (not scheduled or sub.plan in ('trial','max_monthly','max_yearly','legacy'))
        and (sub.status='legacy' or (sub.status<>'expired' and sub.expires_at>now())))
      and s.archived_at is null and upper(trim(b.delivery_name))='EMS' and b.status<>'cancelled'
      and s.next_attempt_at<=now()
      and (case when target is not null then s.id=target else
        b.status in ('booked','dispatched') and s.tracking_status not in ('delivered','returned_to_sender')
        and s.tracking_status_code is distinct from '104'
        and (not scheduled or s.last_checked_at is null or s.last_checked_at<=now()-interval '59 minutes') end)
    order by s.last_checked_at nulls first,s.next_attempt_at,s.id limit remaining
  ) q;
  if ids is null then return jsonb_build_object('reason','empty'); end if;
  update public.tracking_control set lease=ticket,available_at=now()+interval '2 minutes',
    claimed=ids,quota_day=day_th,used=ctrl.used+cardinality(ids),provider_limit=ctrl.provider_limit;
  return jsonb_build_object('lease',ticket,'items',batch);
end $$;

commit;
