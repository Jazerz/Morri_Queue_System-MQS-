-- Requires the MQS catalog and public.is_owner(). No booking or shipment writes.
begin;
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id)
);
-- System defaults have no human creator.
insert into public.expense_categories(name) values
  ('ค่าซ่อมบำรุง'), ('ค่าอุปกรณ์'), ('ค่าจัดส่ง'), ('ค่าบรรจุภัณฑ์'), ('ค่าโฆษณา'),
  ('ค่าแรงพนักงาน'), ('ค่าเช่าสถานที่'), ('ค่าบริการระบบ'), ('ค่าสาธารณูปโภค'), ('อื่น ๆ');

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null check (isfinite(expense_date)),
  category_id uuid not null references public.expense_categories(id),
  title text not null check (length(btrim(title)) between 1 and 200),
  amount numeric not null check (amount > 0 and amount <= 9999999999.99 and scale(amount) <= 2),
  expense_type text not null,
  camera_unit_id uuid references public.camera_units(id),
  check ((expense_type = 'general' and camera_unit_id is null)
      or (expense_type = 'camera' and camera_unit_id is not null)),
  notes text not null default '' check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  voided_at timestamptz,
  voided_by uuid references auth.users(id)
);

create table public.lost_demands (
  id uuid primary key default gen_random_uuid(),
  inquiry_date date not null check (isfinite(inquiry_date)),
  camera_model_id uuid references public.camera_models(id),
  requested_model_name text check (length(btrim(requested_model_name)) between 1 and 120),
  check (num_nonnulls(camera_model_id, requested_model_name) = 1),
  rental_start_date date not null check (isfinite(rental_start_date)),
  rental_end_date date not null check (isfinite(rental_end_date) and rental_end_date >= rental_start_date),
  requested_quantity integer not null check (requested_quantity > 0),
  estimated_amount numeric check (estimated_amount between 0 and 9999999999.99 and scale(estimated_amount) <= 2),
  reason text not null check (reason in ('busy','shortage','repair','delivery','price','missing','other')),
  notes text not null default '' check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  voided_at timestamptz,
  voided_by uuid references auth.users(id)
);

create index expenses_date_idx on public.expenses(expense_date,id) where voided_at is null;
create index expenses_unit_idx on public.expenses(camera_unit_id,expense_date);
create index expenses_category_idx on public.expenses(category_id);
create index lost_demands_date_idx on public.lost_demands(inquiry_date,id) where voided_at is null;
create index lost_demands_model_idx on public.lost_demands(camera_model_id,inquiry_date);
create index bookings_financial_idx on public.bookings(end_date,start_date)
  where status in ('dispatched','returned');

-- Never trust client audit fields. A void is final, even via the Data API.
create function public.audit_financial_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.id := old.id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_table_name <> 'expense_categories' then
    if tg_op = 'UPDATE' and old.voided_at is not null then
      raise exception 'ALREADY_VOIDED';
    end if;
    if new.voided_at is not null then
      new.voided_at := now();
      new.voided_by := auth.uid();
    else
      new.voided_by := null;
    end if;
  end if;
  -- Leave unauthorized inserts to the owner policy before validating references.
  if tg_table_name = 'expenses' and public.is_owner() then
    if tg_op = 'INSERT' or new.category_id <> old.category_id then
      if not exists (select 1 from public.expense_categories where id = new.category_id and active) then
        raise exception 'INVALID_CATEGORY';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.audit_financial_write() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['expense_categories','expenses','lost_demands'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_owner()))', t);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check ((select public.is_owner()))', t);
    execute format('create policy owner_update on public.%I for update to authenticated using ((select public.is_owner())) with check ((select public.is_owner()))', t);
    execute format('create trigger audit_write before insert or update on public.%I for each row execute function public.audit_financial_write()', t);
  end loop;
end $$;
commit;
