begin;
-- Keep existing IDs and grants. One Auth login belongs to exactly one shop.
create table public.workspaces (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 120),
 phone text, return_address text not null default '',
 created_at timestamptz not null default now()
);
insert into public.workspaces(id,name) values ('00000000-0000-4000-8000-000000000000','Morii');
create table public.subscription_plans(
 code text primary key, months int, trial_days int,
 currency text not null default 'thb' check(currency='thb')
);
insert into public.subscription_plans(code,months,trial_days)
 values ('legacy',null,null),('trial',null,15),('monthly',1,null),('yearly',12,null);
-- Access is determined by the paid-through timestamp, independently of collection state.
create table public.subscriptions(
 workspace_id uuid primary key references public.workspaces,
 plan text not null references public.subscription_plans,
 status text not null check(status in ('trialing','active','legacy','expired','canceled','past_due')),
 starts_at timestamptz not null default now(), expires_at timestamptz,
 method text check(method in ('card','promptpay')), auto_renew boolean not null default false,
 stripe_subscription_id text unique, stripe_status text, next_billing_at timestamptz,
 stripe_event_at bigint, stripe_order uuid,
 updated_at timestamptz not null default now(),
 check((plan='legacy' and status='legacy' and expires_at is null) or
 (plan<>'legacy' and status<>'legacy' and expires_at is not null and expires_at>starts_at))
);
insert into public.subscriptions(workspace_id,plan,status)
 select id,'legacy','legacy' from public.workspaces;
create table public.trial_history(
 workspace_id uuid primary key references public.workspaces, owner_id uuid unique not null references auth.users,
 business_key text unique not null, phone text unique not null,
 started_at timestamptz not null default now(), accepted_at timestamptz not null
);
create table public.registration_requests(
 id uuid primary key default gen_random_uuid(), email text not null, phone text not null, shop text not null,
 full_name text not null, source_hash text not null, accepted_at timestamptz not null default now(),
 owner_id uuid unique references auth.users
);
create index registration_rate on public.registration_requests(source_hash,accepted_at);
create index registration_email on public.registration_requests(email,accepted_at);
do $$declare t text;begin
 foreach t in array array['workspaces','subscription_plans','subscriptions','trial_history','registration_requests'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select on public.%I to service_role',t);
 end loop;
end$$;

alter table public.admin_members add column workspace_id uuid not null default '00000000-0000-4000-8000-000000000000' references public.workspaces;
alter table public.admin_members alter column workspace_id drop default;
create index admin_workspace on public.admin_members(workspace_id);
create view public.workspace_members with(security_invoker=true) as
 select workspace_id,user_id,display_name,role,active from public.admin_members;
revoke all on public.workspace_members from public,anon,authenticated;
grant select on public.workspace_members to authenticated;
create function mqs_private.shop() returns uuid language sql stable security definer set search_path='' as $$
 select workspace_id from public.admin_members where user_id=auth.uid() and active
$$;
create function mqs_private.owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_members where user_id=auth.uid() and active and role='owner')
$$;
revoke all on function mqs_private.shop(),mqs_private.owner() from public,anon;
grant execute on function mqs_private.shop(),mqs_private.owner() to authenticated;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.subscriptions where workspace_id=mqs_private.shop()
  and (status='legacy' or (status<>'expired' and expires_at>now())))
$$;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path='' as $$
 select public.is_admin() and mqs_private.owner()
$$;
grant select on public.workspaces,public.subscriptions to authenticated;
create policy own_workspace on public.workspaces for select to authenticated using(id=(select mqs_private.shop()));
create policy own_subscription on public.subscriptions for select to authenticated using(workspace_id=(select mqs_private.shop()));

-- Metadata never grants access. Bind an opaque, server-issued signup request at
-- Auth insert time only. Later metadata edits cannot bind an existing account.
create function public.request_trial(p_email text,p_phone text,p_shop text,p_name text,p_source text)
returns uuid language plpgsql security definer set search_path='' as $$
declare token uuid;
begin
 perform pg_advisory_xact_lock(hashtext(p_source));
 perform pg_advisory_xact_lock(1,hashtext(p_email));
 if (select count(*) from public.registration_requests where source_hash=p_source and accepted_at>now()-interval '1 hour')>=10
 or (select count(*) from public.registration_requests where email=p_email and accepted_at>now()-interval '1 hour')>=3
 then raise exception 'RATE_LIMIT'; end if;
 insert into public.registration_requests(email,phone,shop,full_name,source_hash)
 values(p_email,p_phone,p_shop,p_name,p_source) returning id into token;
 if exists(select 1 from public.trial_history where phone=p_phone or business_key=lower(regexp_replace(p_shop,'[[:space:]]','','g')))
 or exists(select 1 from public.workspaces where lower(regexp_replace(name,'[[:space:]]','','g'))=lower(regexp_replace(p_shop,'[[:space:]]','','g')))
 then return null; end if;
 return token;
end$$;
create function mqs_private.bind_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.raw_user_meta_data ? 'mqs_request' then
   update public.registration_requests set owner_id=new.id
    where id::text=new.raw_user_meta_data->>'mqs_request' and email=lower(new.email)
    and owner_id is null and accepted_at>now()-interval '10 minutes';
 end if;
 return new;
end$$;
revoke all on function mqs_private.bind_signup() from public,anon,authenticated;
create trigger mqs_bind_signup after insert on auth.users for each row execute function mqs_private.bind_signup();

create function public.activate_trial(p_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.registration_requests; w uuid; duration int;
begin
 select a.* into r from public.registration_requests a join auth.users u on u.id=a.owner_id
 where a.owner_id=p_user and u.email_confirmed_at is not null and lower(u.email)=a.email for update of a;
 if not found then raise exception 'VERIFICATION_REQUIRED'; end if;
 select workspace_id into w from public.trial_history where owner_id=p_user;
 if found then return w; end if;
 if exists(select 1 from public.admin_members where user_id=p_user) then raise exception 'ALREADY_MEMBER'; end if;
 insert into public.workspaces(name,phone) values(r.shop,r.phone) returning id into w;
 insert into public.admin_members(user_id,display_name,role,workspace_id) values(p_user,r.full_name,'owner',w);
 insert into public.trial_history(workspace_id,owner_id,business_key,phone,accepted_at)
 values(w,p_user,lower(regexp_replace(r.shop,'[[:space:]]','','g')),r.phone,r.accepted_at);
 select trial_days into duration from public.subscription_plans where code='trial';
 insert into public.subscriptions(workspace_id,plan,status,expires_at) values(w,'trial','trialing',now()+duration*interval '24 hours');
 insert into public.delivery_methods(workspace_id,name,days_before,days_after,requires_address)
 values(w,'นัดรับ',0,0,false),(w,'EMS',2,2,true),(w,'แมสเซนเจอร์',0,0,true);
 insert into public.expense_categories(workspace_id,name)
 select w,unnest(array['ค่าซ่อมบำรุง','ค่าอุปกรณ์','ค่าจัดส่ง','ค่าบรรจุภัณฑ์','ค่าโฆษณา','ค่าแรงพนักงาน','ค่าเช่าสถานที่','ค่าบริการระบบ','ค่าสาธารณูปโภค','อื่น ๆ']);
 return w;
end$$;
revoke all on function public.request_trial(text,text,text,text,text),public.activate_trial(uuid) from public,anon,authenticated;
grant execute on function public.request_trial(text,text,text,text,text),public.activate_trial(uuid) to service_role;

-- Constant default backfills every existing row without firing financial triggers.
do $$declare t text; fk record;
begin
 foreach t in array array['camera_models','camera_units','rental_rates','gadgets','delivery_methods','bookings',
 'booking_cameras','booking_gadgets','booking_shipments','shipment_units','shipment_events','expense_categories','expenses','lost_demands'] loop
   execute format('alter table public.%I add column workspace_id uuid not null default %L references public.workspaces',t,'00000000-0000-4000-8000-000000000000');
   execute format('alter table public.%I alter column workspace_id set default mqs_private.shop()',t);
   execute format('create index on public.%I(workspace_id)',t);
   execute format('create policy tenant_boundary on public.%I as restrictive for all to authenticated using(workspace_id=(select mqs_private.shop()) and (select public.is_admin())) with check(workspace_id=(select mqs_private.shop()) and (select public.is_admin()))',t);
 end loop;
 foreach t in array array['camera_models','camera_units','gadgets','delivery_methods','bookings','booking_shipments','expense_categories'] loop
   execute format('alter table public.%I add unique(workspace_id,id)',t);
 end loop;
 -- Replace rather than duplicate relationships so PostgREST embeddings stay unambiguous.
 for fk in select c.conrelid::regclass as child,c.confrelid::regclass as parent,c.conname,a.attname
  from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.contype='f' and c.connamespace='public'::regnamespace and c.confrelid in
  ('public.camera_models'::regclass,'public.camera_units'::regclass,'public.gadgets'::regclass,
   'public.delivery_methods'::regclass,'public.bookings'::regclass,'public.booking_shipments'::regclass,'public.expense_categories'::regclass)
 loop
   execute format('alter table %s drop constraint %I, add constraint %I foreign key(workspace_id,%I) references %s(workspace_id,id)',fk.child,fk.conname,fk.conname,fk.attname,fk.parent);
 end loop;
 foreach t in array array['camera_models','gadgets','delivery_methods','expense_categories'] loop
   execute format('alter table public.%I drop constraint %I, add unique(workspace_id,name)',t,t||'_name_key');
 end loop;
end$$;
alter table public.camera_units drop constraint camera_units_code_key,add unique(workspace_id,code);
drop index public.shipments_active_barcode;
create unique index shipments_active_barcode on public.booking_shipments(workspace_id,carrier,tracking_number) where archived_at is null;
-- Keep flat legacy keys intact. New keys include a workspace prefix in one URL segment.
alter table public.camera_models add constraint workspace_image check(image_path is null or
 (left(image_path,37)=workspace_id::text||'_' and substring(image_path from 38) ~ '^[0-9a-f-]{36}$') or
 (workspace_id='00000000-0000-4000-8000-000000000000' and image_path ~ '^[0-9a-f-]{36}$'));
create policy image_boundary on storage.objects as restrictive for all to authenticated
 using (bucket_id<>'camera-model-images' or ((select public.is_admin()) and (
  (left(name,37)=(select mqs_private.shop())::text||'_' and substring(name from 38) ~ '^[0-9a-f-]{36}$')
  or ((select mqs_private.shop())='00000000-0000-4000-8000-000000000000' and name ~ '^[0-9a-f-]{36}$'))))
 with check (bucket_id<>'camera-model-images' or ((select public.is_admin()) and
   left(name,37)=(select mqs_private.shop())::text||'_' and substring(name from 38) ~ '^[0-9a-f-]{36}$'));

create or replace function public.list_admin_members()
returns table(user_id uuid, display_name text, email text, active boolean, role text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  return query select m.user_id,m.display_name,u.email::text,m.active,m.role
    from public.admin_members m join auth.users u on u.id=m.user_id
    where m.workspace_id=mqs_private.shop() order by (m.role='owner') desc,m.display_name,m.user_id;
end $$;

-- This RPC never creates/promotes an owner and never changes Auth credentials.
create or replace function public.add_admin_member(member_email text, member_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  if member_name is null or length(trim(member_name)) not between 1 and 120 then
    raise exception 'INVALID_NAME';
  end if;
  select id into target from auth.users where lower(email)=lower(trim(member_email));
  if target is null or exists(select 1 from public.registration_requests where owner_id=target)
  or exists(select 1 from auth.users where id=target and raw_app_meta_data ? 'mqs_admin_shop'
    and raw_app_meta_data->>'mqs_admin_shop' <> mqs_private.shop()::text) then raise exception 'USER_NOT_FOUND'; end if;
  insert into public.admin_members(user_id,display_name,active,role,workspace_id)
    values(target,trim(member_name),true,'admin',mqs_private.shop());
  return target;
end $$;

create or replace function public.set_admin_active(member_id uuid, enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare target_role text;
begin
  if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
  select role into target_role from public.admin_members where user_id=member_id and workspace_id=mqs_private.shop() for update;
  if target_role is null then raise exception 'USER_NOT_FOUND'; end if;
  if target_role='owner' or member_id=auth.uid() then raise exception 'OWNER_PROTECTED'; end if;
  if enabled is null then raise exception 'INVALID_STATUS'; end if;
  update public.admin_members set active=enabled where user_id=member_id and workspace_id=mqs_private.shop();
end $$;

create or replace function public.set_booking_status(booking_id uuid, expected_version integer, new_status text) returns uuid
language plpgsql security definer set search_path=''
as $$ declare doc jsonb; begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  select to_jsonb(b) into doc from public.bookings b where b.workspace_id=mqs_private.shop() and b.id=booking_id;
  if doc is null then raise exception 'BOOKING_NOT_FOUND'; end if;
  doc := doc || jsonb_build_object('expected_version',expected_version,'status',new_status,
    'cameras',(select jsonb_agg(jsonb_build_object('unit_id',bc.unit_id,'price',bc.price)) from public.booking_cameras bc where bc.booking_id=set_booking_status.booking_id),
    'gadgets',coalesce((select jsonb_agg(jsonb_build_object('gadget_id',bg.gadget_id,'quantity',bg.quantity)) from public.booking_gadgets bg where bg.booking_id=set_booking_status.booking_id),'[]'::jsonb));
  return public.save_booking(doc);
end $$;
revoke all on function public.set_booking_status(uuid,integer,text) from public, anon;
grant execute on function public.set_booking_status(uuid,integer,text) to authenticated;
create or replace function public.set_camera_preparation(
  camera_id uuid, expected_version integer, completed boolean
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare parent_id uuid; current_booking public.bookings%rowtype;
begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  if completed is null then raise exception 'INVALID_COMPLETION'; end if;
  select booking_id into parent_id from public.booking_cameras where workspace_id=mqs_private.shop() and id=camera_id;
  if parent_id is null then raise exception 'TASK_NOT_FOUND'; end if;
  select * into current_booking from public.bookings where workspace_id=mqs_private.shop() and id=parent_id for update;
  if current_booking.version is distinct from expected_version then
    raise exception 'STALE_VERSION' using errcode='40001';
  end if;
  if current_booking.status='cancelled' then raise exception 'TASK_CANCELLED'; end if;
  update public.booking_cameras set preparation_completed=completed
    where workspace_id=mqs_private.shop() and id=camera_id and booking_id=parent_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  update public.bookings set version=version+1,updated_at=now(),updated_by=auth.uid() where workspace_id=mqs_private.shop() and id=parent_id;
  return parent_id;
end $$;
revoke all on function public.set_camera_preparation(uuid,integer,boolean) from public, anon;
grant execute on function public.set_camera_preparation(uuid,integer,boolean) to authenticated;

create or replace function public.save_booking(payload jsonb) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  target_id uuid := nullif(payload->>'id','')::uuid;
  previous public.bookings%rowtype;
  delivery public.delivery_methods%rowtype;
  old_items jsonb := '[]'::jsonb;
  old_gadgets uuid[] := array[]::uuid[];
  item jsonb;
  camera record;
  old_item jsonb;
  start_day date := (payload->>'start_date')::date;
  end_day date := (payload->>'end_date')::date;
  method_id uuid := (payload->>'delivery_method_id')::uuid;
  state text := payload->>'status';
  before_days integer;
  after_days integer;
  delivery_label text;
  address_required boolean;
  appointment time without time zone;
  return_appointment time without time zone;
begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  if jsonb_typeof(payload->'cameras') is distinct from 'array'
     or jsonb_array_length(payload->'cameras') < 1 then raise exception 'CAMERAS_REQUIRED'; end if;
  if jsonb_typeof(payload->'gadgets') is distinct from 'array' then raise exception 'INVALID_GADGETS'; end if;
  if (select count(*) <> count(distinct value->>'unit_id') from jsonb_array_elements(payload->'cameras')) then
    raise exception 'DUPLICATE_CAMERA';
  end if;
  if target_id is not null then
    select * into previous from public.bookings where workspace_id=mqs_private.shop() and id=target_id for update;
    if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
    if (payload->>'expected_version')::integer is distinct from previous.version then
      raise exception 'STALE_VERSION' using errcode='40001';
    end if;
    select coalesce(jsonb_agg(to_jsonb(bc)), '[]'::jsonb) into old_items from public.booking_cameras bc where booking_id=target_id;
    select coalesce(array_agg(gadget_id),array[]::uuid[]) into old_gadgets from public.booking_gadgets where booking_id=target_id;
  end if;
  select * into delivery from public.delivery_methods where workspace_id=mqs_private.shop() and id=method_id;
  if not found then raise exception 'INVALID_DELIVERY'; end if;
  if target_id is not null and method_id=previous.delivery_method_id then
    before_days := previous.days_before; after_days := previous.days_after;
    delivery_label := previous.delivery_name; address_required := previous.requires_address;
  else
    if not delivery.active then raise exception 'INACTIVE_DELIVERY'; end if;
    before_days := delivery.days_before; after_days := delivery.days_after;
    delivery_label := delivery.name; address_required := delivery.requires_address;
  end if;
  if payload ? 'appointment_time' then
    if nullif(payload->>'appointment_time','') is not null
       and (payload->>'appointment_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:00)?$' then
      raise exception 'INVALID_APPOINTMENT_TIME';
    end if;
    appointment := nullif(payload->>'appointment_time','')::time;
  else
    appointment := previous.appointment_time;
  end if;
  if upper(trim(delivery_label)) = 'EMS' then appointment := null; end if;
  if payload ? 'return_appointment_time' then
    if nullif(payload->>'return_appointment_time','') is not null
       and (payload->>'return_appointment_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:00)?$' then
      raise exception 'INVALID_RETURN_APPOINTMENT_TIME';
    end if;
    return_appointment := nullif(payload->>'return_appointment_time','')::time;
  else
    return_appointment := previous.return_appointment_time;
  end if;
  if not (before_days=0 and after_days=0 and delivery_label ~* '(นัดรับ|แมส|เเมส|messenger|pickup)') then
    return_appointment := null;
  end if;
  -- All booking writers use this RPC. Lock every selected physical camera in
  -- stable order BEFORE checking availability. A concurrent writer waits, then
  -- the following statements see its committed bookings (READ COMMITTED).
  perform u.id from public.camera_units u
    where u.workspace_id=mqs_private.shop() and u.id in (select (value->>'unit_id')::uuid from jsonb_array_elements(payload->'cameras'))
    order by u.id for update;
  if state <> 'cancelled' and exists (
    select 1 from public.booking_cameras bc join public.bookings b on b.id=bc.booking_id
    where bc.workspace_id=mqs_private.shop() and bc.unit_id in (select (value->>'unit_id')::uuid from jsonb_array_elements(payload->'cameras'))
      and not bc.cancelled and b.status <> 'cancelled'
      and (target_id is null or b.id <> target_id)
      and (
        public.booking_occupied_interval(start_day,end_day,before_days,after_days,delivery_label,appointment,return_appointment)
          && public.booking_occupied_interval(b.start_date,b.end_date,b.days_before,b.days_after,b.delivery_name,b.appointment_time,b.return_appointment_time)
        or (before_days=0 and after_days=0 and b.days_before=0 and b.days_after=0
          and delivery_label ~* '(นัดรับ|แมส|เเมส|messenger|pickup)'
          and b.delivery_name ~* '(นัดรับ|แมส|เเมส|messenger|pickup)'
          and ((end_day+1=b.start_date and (return_appointment is null or b.appointment_time is null))
            or (b.end_date+1=start_day and (b.return_appointment_time is null or appointment is null))))
      )
  ) then
    raise exception 'CAMERA_RETURN_OVERLAP' using errcode='23P01';
  end if;
  if target_id is null then
    insert into public.bookings(customer_name,phone,address,notes,start_date,end_date,delivery_method_id,delivery_name,
      days_before,days_after,requires_address,status,created_by,updated_by,appointment_time,return_appointment_time)
    values(trim(payload->>'customer_name'),trim(payload->>'phone'),coalesce(payload->>'address',''),coalesce(payload->>'notes',''),
      start_day,end_day,method_id,delivery_label,before_days,after_days,address_required,state,auth.uid(),auth.uid(),appointment,return_appointment)
    returning id into target_id;
  else
    update public.bookings set customer_name=trim(payload->>'customer_name'), phone=trim(payload->>'phone'),
      address=coalesce(payload->>'address',''), notes=coalesce(payload->>'notes',''), start_date=start_day,end_date=end_day,
      delivery_method_id=method_id,delivery_name=delivery_label,days_before=before_days,days_after=after_days,
      requires_address=address_required,appointment_time=appointment,return_appointment_time=return_appointment,status=state,version=version+1,updated_by=auth.uid(),updated_at=now()
    where workspace_id=mqs_private.shop() and id=target_id;
    delete from public.booking_cameras where booking_id=target_id;
    delete from public.booking_gadgets where booking_id=target_id;
  end if;
  -- Consistent order reduces deadlocks when concurrent bookings select many units.
  for item in select value from jsonb_array_elements(payload->'cameras') order by value->>'unit_id' loop
    select u.*,m.name as model_name,m.active as model_active into camera
      from public.camera_units u join public.camera_models m on m.id=u.model_id where u.workspace_id=mqs_private.shop() and u.id=(item->>'unit_id')::uuid;
    if not found then raise exception 'INVALID_CAMERA'; end if;
    select value into old_item from jsonb_array_elements(old_items) where value->>'unit_id'=item->>'unit_id';
    if (not camera.active or not camera.model_active) and old_item is null then raise exception 'INACTIVE_CAMERA'; end if;
    insert into public.booking_cameras(id,preparation_completed,booking_id,unit_id,model_id,model_name,unit_code,unit_number,color,price,blocked_start,blocked_end,cancelled)
    values(coalesce((old_item->>'id')::uuid,gen_random_uuid()),coalesce((old_item->>'preparation_completed')::boolean,false),target_id,camera.id,coalesce((old_item->>'model_id')::uuid,camera.model_id),coalesce(old_item->>'model_name',camera.model_name),
      coalesce(old_item->>'unit_code',camera.code),coalesce(old_item->>'unit_number',camera.number),coalesce(old_item->>'color',camera.color),
      (item->>'price')::numeric,start_day-before_days,end_day+after_days,state='cancelled');
  end loop;
  for item in select value from jsonb_array_elements(payload->'gadgets') loop
    if not exists(select 1 from public.gadgets where workspace_id=mqs_private.shop() and id=(item->>'gadget_id')::uuid
      and (active or id=any(old_gadgets))) then raise exception 'INACTIVE_GADGET'; end if;
    insert into public.booking_gadgets(booking_id,gadget_id,quantity) values(target_id,(item->>'gadget_id')::uuid,(item->>'quantity')::integer);
  end loop;
  return target_id;
end $$;
revoke all on function public.save_booking(jsonb) from public, anon;
grant execute on function public.save_booking(jsonb) to authenticated;


create or replace function mqs_private.write_shipment(target uuid, expected integer, parcel jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  b public.bookings;
  prior public.booking_shipments;
  sid uuid := (parcel->>'id')::uuid;
  barcode text := parcel->>'tracking_number';
  way text := parcel->>'direction';
  units uuid[];
begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  select * into b from public.bookings where workspace_id=mqs_private.shop() and id=target for update;
  if not found or upper(trim(b.delivery_name)) <> 'EMS' or b.status='cancelled' then raise exception 'INVALID_BOOKING'; end if;
  if b.version is distinct from expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
  select array_agg(distinct value::uuid) into units from jsonb_array_elements_text(parcel->'unit_ids');
  if units is null or cardinality(units) <> (select count(*) from public.booking_cameras
      where booking_id=target and unit_id=any(units) and not cancelled) then raise exception 'INVALID_UNITS'; end if;
  if sid is not null then
    select * into prior from public.booking_shipments where id=sid and booking_id=target
      and direction=way and archived_at is null for update;
    if not found or prior.revision is distinct from (parcel->>'revision')::integer then
      raise exception 'STALE_VERSION' using errcode='40001';
    end if;
    if prior.tracking_number <> barcode then
      update public.booking_shipments set archived_at=now(),updated_at=now(),updated_by=auth.uid() where id=sid;
      sid := null;
    else
      update public.booking_shipments set revision=revision+1,updated_at=now(),updated_by=auth.uid() where id=sid;
      delete from public.shipment_units where shipment_id=sid;
    end if;
  end if;
  if sid is null then
    insert into public.booking_shipments(booking_id,direction,tracking_number,created_by,updated_by)
      values(target,way,barcode,auth.uid(),auth.uid()) returning id into sid;
  end if;
  insert into public.shipment_units(shipment_id,unit_id) select sid,unnest(units);
  return sid;
end $$;

-- Only the scheduled worker may reserve across workspaces.
drop function public.claim_tracking(uuid,boolean,integer);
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

create or replace function public.finish_tracking(ticket uuid, results jsonb, provider_used integer,
  provider_cap integer, cooldown integer)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  ctrl public.tracking_control;
  item jsonb;
  s public.booking_shipments;
  latest jsonb;
  stamp timestamptz;
  applied integer := 0;
begin
  select * into ctrl from public.tracking_control for update;
  if ctrl.lease is null or ctrl.lease is distinct from ticket or ctrl.available_at<=now() then
    raise exception 'STALE_LEASE';
  end if;
  for item in select value from jsonb_array_elements(results) loop
    select * into s from public.booking_shipments where id=(item->>'id')::uuid
      and id=any(ctrl.claimed) and archived_at is null for update;
    if not found then continue; end if;
    if item->>'error' is not null then
      update public.booking_shipments set sync_error=item->>'error',failures=failures+1,
        updated_at=now(),next_attempt_at=now()+interval '1 minute' * power(2,least(failures,8))
        where id=s.id;
      continue;
    end if;
    insert into public.shipment_events(workspace_id,shipment_id,event_time,status_code,status_description,location)
      select s.workspace_id,s.id,e.event_time,e.status_code,e.status_description,e.location
      from jsonb_to_recordset(item->'events') e(event_time timestamptz,status_code text,status_description text,location text)
      on conflict do nothing;
    latest := coalesce(item->'latest',item->'events'->0);
    stamp := (latest->>'event_time')::timestamptz;
    -- Empty or older snapshots cannot erase a successful scan.
    if s.latest_event_at is null or stamp>s.latest_event_at
      or (stamp=s.latest_event_at and item->>'status'='delivered') then
      update public.booking_shipments set tracking_status=item->>'status',
        tracking_status_code=latest->>'status_code', tracking_status_description=latest->>'status_description',
        latest_location=latest->>'location', latest_event_at=stamp,
        delivered_at=case when item->>'status'='delivered' then stamp end where id=s.id;
    end if;
    update public.booking_shipments set last_checked_at=now(),updated_at=now(),
      sync_error=null,failures=0,next_attempt_at=now()+interval '30 seconds' where id=s.id;
    applied:=applied+1;
  end loop;
  update public.tracking_control set lease=null,claimed='{}',
    used=greatest(used,provider_used),provider_limit=least(provider_limit,provider_cap),
    available_at=now()+make_interval(secs=>greatest(3,cooldown));
  return applied;
end $$;
revoke all on function public.claim_tracking(uuid,boolean,integer,uuid), public.finish_tracking(uuid,jsonb,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_tracking(uuid,boolean,integer,uuid), public.finish_tracking(uuid,jsonb,integer,integer,integer) to service_role;
commit;
