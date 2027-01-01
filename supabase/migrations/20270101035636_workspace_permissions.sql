begin;
-- Keep the existing PostgREST contract while isolating privileged bodies from
-- the exposed schema. Existing policy dependencies follow the moved OIDs.
alter function public.is_admin() set schema mqs_private;
alter function public.is_owner() set schema mqs_private;
alter function public.list_admin_members() set schema mqs_private;
alter function public.add_admin_member(text,text) set schema mqs_private;
alter function public.set_admin_active(uuid,boolean) set schema mqs_private;
alter function public.save_booking(jsonb) set schema mqs_private;
alter function public.set_booking_status(uuid,integer,text) set schema mqs_private;
alter function public.set_camera_preparation(uuid,integer,boolean) set schema mqs_private;
revoke all on schema mqs_private from public,anon;
revoke execute on all functions in schema mqs_private from public,anon;

create function public.is_admin() returns boolean language sql stable security invoker set search_path=''
 as $$ select mqs_private.is_admin() $$;
create function public.is_owner() returns boolean language sql stable security invoker set search_path=''
 as $$ select mqs_private.is_owner() $$;
create function public.list_admin_members()
 returns table(user_id uuid, display_name text, email text, active boolean, role text)
 language sql stable security invoker set search_path='' as $$ select * from mqs_private.list_admin_members() $$;
create function public.add_admin_member(member_email text, member_name text)
 returns uuid language sql security invoker set search_path='' as $$ select mqs_private.add_admin_member($1,$2) $$;
create function public.set_admin_active(member_id uuid, enabled boolean)
 returns void language sql security invoker set search_path='' as $$ select mqs_private.set_admin_active($1,$2) $$;
create function public.save_booking(payload jsonb)
 returns uuid language sql security invoker set search_path='' as $$ select mqs_private.save_booking($1) $$;
create function public.set_booking_status(booking_id uuid, expected_version integer, new_status text)
 returns uuid language sql security invoker set search_path='' as $$ select mqs_private.set_booking_status($1,$2,$3) $$;
create function public.set_camera_preparation(camera_id uuid, expected_version integer, completed boolean)
 returns uuid language sql security invoker set search_path='' as $$ select mqs_private.set_camera_preparation($1,$2,$3) $$;
revoke all on function public.is_admin(),public.is_owner(),public.list_admin_members(),
 public.add_admin_member(text,text),public.set_admin_active(uuid,boolean),public.save_booking(jsonb),
 public.set_booking_status(uuid,integer,text),public.set_camera_preparation(uuid,integer,boolean) from public,anon;
grant execute on function public.is_admin(),public.is_owner(),public.list_admin_members(),
 public.add_admin_member(text,text),public.set_admin_active(uuid,boolean),public.save_booking(jsonb),
 public.set_booking_status(uuid,integer,text),public.set_camera_preparation(uuid,integer,boolean) to authenticated;
commit;
