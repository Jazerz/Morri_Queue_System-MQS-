begin;
create table public.booking_shipments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  direction text not null check(direction in ('outbound','return')),
  carrier text not null default 'thailand_post' check(carrier='thailand_post'),
  tracking_number text not null check(tracking_number ~ '^E[A-Z][0-9]{9}TH$'),
  tracking_status text not null default 'pending_acceptance' check(tracking_status in
    ('pending_acceptance','accepted','in_transit','arrived_destination','out_for_delivery',
     'delivered','delivery_failed','returned_to_sender','not_found','unknown')),
  tracking_status_code text,
  tracking_status_description text,
  latest_location text,
  latest_event_at timestamptz,
  last_checked_at timestamptz,
  delivered_at timestamptz,
  sync_error text,
  failures integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  archived_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id)
);
create unique index shipments_active_barcode on public.booking_shipments(carrier,tracking_number) where archived_at is null;
create index shipments_booking on public.booking_shipments(booking_id,direction);
create index shipments_due on public.booking_shipments(next_attempt_at) where archived_at is null;
-- save_booking recreates booking_cameras. Keep the physical unit snapshot independently.
create table public.shipment_units (
  shipment_id uuid not null references public.booking_shipments(id),
  unit_id uuid not null references public.camera_units(id),
  primary key(shipment_id,unit_id)
);
create index shipment_unit_lookup on public.shipment_units(unit_id);
create table public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.booking_shipments(id),
  event_time timestamptz not null,
  status_code text not null,
  status_description text not null,
  location text not null default '',
  created_at timestamptz not null default now(),
  unique(shipment_id,event_time,status_code,location)
);
-- One server-only reservation covers all Vercel instances, manual and scheduled.
create table public.tracking_control (
  singleton boolean primary key default true check(singleton),
  lease uuid, available_at timestamptz not null default now(),
  quota_day date, used integer not null default 0, provider_limit integer,
  claimed uuid[] not null default '{}'
);
insert into public.tracking_control default values;
alter table public.tracking_control enable row level security;
alter table public.booking_shipments enable row level security;
alter table public.shipment_events enable row level security;
alter table public.shipment_units enable row level security;
revoke all on public.tracking_control, public.booking_shipments, public.shipment_units, public.shipment_events from public, anon, authenticated;
grant select on public.booking_shipments, public.shipment_units, public.shipment_events to authenticated;
create policy admin_read on public.booking_shipments for select to authenticated using ((select public.is_admin()));
create policy admin_read on public.shipment_units for select to authenticated using ((select public.is_admin()));
create policy admin_read on public.shipment_events for select to authenticated using ((select public.is_admin()));

create schema if not exists mqs_private;
grant usage on schema mqs_private to authenticated;
create function mqs_private.write_shipment(target uuid, expected integer, parcel jsonb)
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
  select * into b from public.bookings where id=target for update;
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
  insert into public.shipment_units select sid,unnest(units);
  return sid;
end $$;
revoke all on function mqs_private.write_shipment(uuid,integer,jsonb) from public,anon;
grant execute on function mqs_private.write_shipment(uuid,integer,jsonb) to authenticated;
create function public.save_shipment(target uuid, expected integer, parcel jsonb)
returns uuid language sql security invoker set search_path='' as $$
  select mqs_private.write_shipment(target,expected,parcel)
$$;
-- Reuse all conflict, version and availability checks in the existing transaction.
create function public.save_booking_with_shipments(payload jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare bid uuid; v integer; item jsonb;
begin
  bid := public.save_booking(payload - 'shipments');
  select version into v from public.bookings where id=bid;
  for item in select value from jsonb_array_elements(payload->'shipments') loop
    perform public.save_shipment(bid,v,item);
  end loop;
  return bid;
end $$;
revoke all on function public.save_shipment(uuid,integer,jsonb),public.save_booking_with_shipments(jsonb) from public,anon;
grant execute on function public.save_shipment(uuid,integer,jsonb),public.save_booking_with_shipments(jsonb) to authenticated;

-- The invoker worker must also be able to check eligibility on existing bookings.
grant select(id,delivery_name,status) on public.bookings to service_role;
grant select,update on public.tracking_control,public.booking_shipments to service_role;
grant select,insert on public.shipment_events to service_role;
create function public.claim_tracking(target uuid, scheduled boolean, daily_cap integer)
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
    where s.archived_at is null and upper(trim(b.delivery_name))='EMS' and b.status<>'cancelled'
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

create function public.finish_tracking(ticket uuid, results jsonb, provider_used integer,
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
    insert into public.shipment_events(shipment_id,event_time,status_code,status_description,location)
      select s.id,e.event_time,e.status_code,e.status_description,e.location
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
revoke all on function public.claim_tracking(uuid,boolean,integer), public.finish_tracking(uuid,jsonb,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_tracking(uuid,boolean,integer), public.finish_tracking(uuid,jsonb,integer,integer,integer) to service_role;
commit;
