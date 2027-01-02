import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { beforeAll, afterAll, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const old = randomUUID(),
  owner = randomUUID(),
  admin = randomUUID(),
  other = randomUUID();
const db = new PGlite({ extensions: { btree_gist } });
async function one(sql: string) {
  return (await db.query<Record<string, string>>(sql)).rows[0];
}
async function as(id: string, sql: string) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    return (await tx.query(sql)).rows;
  });
}
let w: string;
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,raw_app_meta_data jsonb,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema public,auth to authenticated,anon,service_role;
 create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;
 grant select,insert,delete on storage.objects to authenticated;`);
  for (const file of (await readdir("supabase/migrations")).sort()) {
    if (file.includes("workspace_memberships"))
      await db.exec(`insert into auth.users(id,email) values('${old}','old@shop.test'),('${admin}','admin@shop.test');
 insert into admin_members values('${old}','Owner',true,'owner');insert into camera_models(name) values('Canon');
 insert into storage.objects values('camera-model-images','${old}')`);
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
  }
  await db.exec(
    `insert into auth.users(id,email,raw_user_meta_data) values('${owner}','new@shop.test',jsonb_build_object('mqs_request',public.request_trial('new@shop.test','0811111111','Shop','New','source')))`,
  );
  await expect(one(`select activate_trial('${owner}')`)).rejects.toThrow(
    "VERIFICATION_REQUIRED",
  );
  await db.exec(
    `update auth.users set email_confirmed_at=now() where id='${owner}'`,
  );
  w = (await one(`select activate_trial('${owner}') w`)).w;
}, 90000);
afterAll(() => db.close());
it("denies unlinked Auth signups, including metadata added after email confirmation", async () => {
  const direct = randomUUID();
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('${direct}','direct@shop.test',now());
    update auth.users set raw_user_meta_data=jsonb_build_object(
      'mqs_request',request_trial('direct@shop.test','0899999999','Direct','Direct','source'),
      'role','owner','workspace_id','${w}') where id='${direct}'`);
  await expect(one(`select activate_trial('${direct}')`)).rejects.toThrow(
    "VERIFICATION_REQUIRED",
  );
  for (const table of [
    "workspaces",
    "workspace_members",
    "subscriptions",
    "camera_models",
    "bookings",
    "payments",
    "storage.objects",
  ]) {
    expect(await as(direct, `select * from ${table}`)).toEqual([]);
  }
  expect(
    await as(direct, "select is_admin() as access, is_owner() as owner"),
  ).toEqual([{ access: false, owner: false }]);
  await expect(
    as(direct, "select request_trial('a','b','c','d','e')"),
  ).rejects.toThrow();
  await expect(
    as(direct, `select activate_trial('${direct}')`),
  ).rejects.toThrow();
});
it("throttles trial requests independently by email and source", async () => {
  const request = (email: string, source: string) =>
    one(
      `select request_trial('${email}','0844444444','Rate','Test','${source}')`,
    );
  for (let i = 0; i < 3; i++) await request("same@shop.test", "origin-" + i);
  await expect(request("same@shop.test", "elsewhere")).rejects.toThrow(
    "RATE_LIMIT",
  );
  for (let i = 0; i < 10; i++) await request(i + "@shop.test", "shared");
  await expect(request("another@shop.test", "shared")).rejects.toThrow(
    "RATE_LIMIT",
  );
});
it("preserves Morii, binds verified signup once and prevents another trial", async () => {
  expect(await as(old, "select status from subscriptions")).toEqual([
    { status: "legacy" },
  ]);
  expect((await one(`select activate_trial('${owner}') w`)).w).toBe(w);
  expect(
    await as(
      owner,
      "select status,expires_at-starts_at=interval '15 days' as duration from subscriptions",
    ),
  ).toEqual([{ status: "trialing", duration: true }]);
  expect(await as(owner, "select * from expense_categories")).toHaveLength(10);
  expect(
    (
      await one(
        "select request_trial('other@shop.test','0822222222','S hop','Other','ip') token",
      )
    ).token,
  ).toBeNull();
  await expect(
    as(owner, `select activate_trial('${owner}')`),
  ).rejects.toThrow();
});
it("isolates catalog keys, admins, financial references, storage and booking RPCs", async () => {
  expect(await as(owner, "select * from camera_models")).toEqual([]);
  await as(owner, "insert into camera_models(name) values('Canon')");
  expect(await as(old, "select * from camera_models")).toHaveLength(1);
  await as(owner, "select add_admin_member('admin@shop.test','Staff')");
  expect(await as(admin, "select * from camera_models")).toHaveLength(1);
  expect(await as(admin, "select * from expense_categories")).toHaveLength(0);
  await expect(as(admin, "select * from list_admin_members()")).rejects.toThrow(
    "OWNER_REQUIRED",
  );
  await expect(
    as(old, `select set_admin_active('${admin}',false)`),
  ).rejects.toThrow("USER_NOT_FOUND");
  expect(await as(old, "select * from list_admin_members()")).toHaveLength(1);
  expect(await as(owner, "select * from storage.objects")).toEqual([]);
  await as(
    admin,
    `insert into storage.objects values('camera-model-images','${w}_${other}')`,
  );
  expect(await as(old, "select * from storage.objects")).toHaveLength(1);
  await expect(
    as(
      old,
      `insert into storage.objects values('camera-model-images','${w}_${owner}')`,
    ),
  ).rejects.toThrow();
  const foreign = (
    await one(`select id from camera_models where workspace_id<>'${w}'`)
  ).id;
  await expect(
    as(
      owner,
      `insert into camera_units(model_id,code,number,color) values('${foreign}','a','a','b')`,
    ),
  ).rejects.toThrow();
  await expect(
    as(
      owner,
      `insert into lost_demands(inquiry_date,camera_model_id,rental_start_date,rental_end_date,requested_quantity,reason) values(current_date,'${foreign}',current_date,current_date,1,'busy')`,
    ),
  ).rejects.toThrow();
  await as(
    old,
    `insert into camera_units(model_id,code,number,color) values('${foreign}','a','a','b')`,
  );
  const unit = (await one("select id from camera_units")).id;
  const booking = JSON.stringify({
    start_date: "2027-01-01",
    end_date: "2027-01-02",
    customer_name: "a",
    phone: "123",
    delivery_method_id: (
      await one(
        `select id from delivery_methods where workspace_id<>'${w}' and name='นัดรับ'`,
      )
    ).id,
    cameras: [{ unit_id: unit, price: 0 }],
    gadgets: [],
    status: "booked",
  });
  await as(old, `select save_booking('${booking}')`);
  await expect(as(owner, `select save_booking('${booking}')`)).rejects.toThrow(
    "INVALID_DELIVERY",
  );
  const bid = (await one("select id from bookings")).id;
  await expect(
    as(admin, `select set_booking_status('${bid}',1,'cancelled')`),
  ).rejects.toThrow("BOOKING_NOT_FOUND");
  expect(await as(admin, "select * from bookings")).toEqual([]);
});
it("expires at the timestamp, keeps renewal access and restores only on verified settlement", async () => {
  await db.exec(`update subscriptions set starts_at=now()-interval '16 days',expires_at=now()-interval '1 day' where workspace_id='${w}';
 insert into stripe_customers values('${w}','cus')`);
  expect(await as(owner, "select * from camera_models")).toHaveLength(0);
  expect(await as(owner, "select * from subscriptions")).toHaveLength(1);
  expect(await as(owner, "select role from admin_members")).toEqual([
    { role: "owner" },
  ]);
  expect(await as(owner, "select is_admin() as access")).toEqual([
    { access: false },
  ]);
  await expect(
    as(owner, "insert into camera_models(name) values('Expired')"),
  ).rejects.toThrow();
  await expect(as(admin, "select apply_billing_event('{}')")).rejects.toThrow();
});
async function reserve(method: string) {
  const sql = `select (reserve_checkout('${w}','${owner}','cus','monthly','${method}',1,'price')).id`;
  return (await one(sql)).id;
}
async function send(order: string, e: Record<string, unknown>) {
  const data = {
    order,
    workspace: w,
    event: randomUUID(),
    time: 1,
    kind: "payment_intent.succeeded",
    outcome: "paid",
    ref: order,
    amount: 1,
    price: "price",
    currency: "thb",
    method: "promptpay",
    plan: "monthly",
    customer: "cus",
    paid: "2028-01-31T10:00:00Z",
    ...e,
  };
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    await tx.query("select apply_billing_event($1)", [data]);
  });
}
it("serializes pending orders, retries expired QR, deduplicates events and extends calendar months", async () => {
  for (const outcome of ["expired", "failed"]) {
    const id = await reserve("promptpay");
    await db.exec(
      `update billing_orders set provider_id=id::text where id='${id}'`,
    );
    await send(id, { outcome, paid: null });
    expect(await as(owner, "select * from camera_models")).toHaveLength(0);
  }
  const id = await reserve("promptpay");
  expect(await reserve("promptpay")).toBe(id);
  await expect(reserve("card")).rejects.toThrow("OPEN_ORDER");
  await db.exec(
    `update billing_orders set provider_id=id::text where id='${id}'`,
  );
  await expect(send(id, { amount: 2 })).rejects.toThrow("INVALID_ORDER");
  await send(id, { event: "same" });
  await send(id, { event: "same" });
  await send(id, {});
  await send(id, { outcome: "failed" });
  expect(await as(owner, "select * from camera_models")).toHaveLength(1);
  expect(await as(admin, "select * from payments")).toHaveLength(0);
  expect(
    await as(owner, "select * from payments where status='paid'"),
  ).toHaveLength(1);
  const expiry = () =>
    as(owner, "select expires_at as expiry from subscriptions");
  expect(await expiry()).toEqual([
    { expiry: new Date("2028-02-29T10:00:00Z") },
  ]);
  await db.exec("update billing_orders set updated_at=now()-interval '1 day'");
  const next = await reserve("promptpay");
  await db.exec(
    `update billing_orders set provider_id=id::text where id='${next}'`,
  );
  await send(next, { paid: "2028-02-01T10:00:00Z" });
  expect(await expiry()).toEqual([
    { expiry: new Date("2028-03-29T10:00:00Z") },
  ]);
});
it("uses Stripe periods, handles cancellation and ignores stale invoices", async () => {
  await db.exec(
    `update billing_orders set updated_at=now()-interval '1 day';update subscriptions set starts_at=now()-interval '2 days',expires_at=now()-interval '1 day' where workspace_id='${w}'`,
  );
  const id = await reserve("card");
  const evt = {
    subscription: "sub",
    method: "card",
    raw: "active",
    renew: true,
    kind: "invoice.paid",
    start: "2028-02-01",
    end: "2028-03-01",
  };
  await send(id, {
    ...evt,
    kind: "customer.subscription.created",
    outcome: "sync",
  });
  expect(await as(owner, "select * from camera_models")).toHaveLength(0);
  await send(id, evt);
  await send(id, {
    ...evt,
    kind: "customer.subscription.deleted",
    raw: "canceled",
    renew: false,
    time: 4,
    outcome: "sync",
  });
  await send(id, {
    ...evt,
    ref: "older",
    start: "2028-01-01",
    end: "2028-02-01",
  });
  expect(
    await as(
      owner,
      "select status,auto_renew,extract(month from expires_at at time zone 'Asia/Bangkok')::int as m from subscriptions",
    ),
  ).toEqual([{ status: "canceled", auto_renew: false, m: 3 }]);
});

it("enforces Pro and Max quotas, including reactivation, downgrade and pending reservations", async () => {
  const model = (
    await one(`select id from camera_models where workspace_id='${w}'`)
  ).id;
  const change = async (plan: string) =>
    db.exec(
      `update subscriptions set plan='${plan}',status='active',starts_at=now(),expires_at=now()+interval '1 month' where workspace_id='${w}'`,
    );
  const add = (start: number, end: number) =>
    as(
      owner,
      `insert into camera_units(model_id,code,number,color) select '${model}','C'||i,i::text,'red' from generate_series(${start},${end}) i`,
    );
  await change("monthly");
  await add(1, 10);
  await expect(add(11, 11)).rejects.toThrow("CAMERA_LIMIT");
  await expect(as(admin, "select plan_usage()")).rejects.toThrow(
    "OWNER_REQUIRED",
  );
  await db.exec(
    `insert into auth.users(id,email) values ('${other}','third@shop.test')`,
  );
  await expect(
    as(owner, "select add_admin_member('third@shop.test','Third')"),
  ).rejects.toThrow("MEMBER_LIMIT");
  const demand =
    "insert into lost_demands(inquiry_date,requested_model_name,rental_start_date,rental_end_date,requested_quantity,reason) values(current_date,'Other',current_date,current_date,1,'missing')";
  await expect(as(owner, demand)).rejects.toThrow();
  await change("max_yearly");
  await as(owner, demand);
  await as(owner, "select add_admin_member('third@shop.test','Third')");
  await add(11, 50);
  await expect(add(51, 51)).rejects.toThrow("CAMERA_LIMIT");
  await db.exec(
    `update billing_orders set updated_at=now()-interval '1 day';update subscriptions set starts_at=now()-interval '2 days',expires_at=now()-interval '1 day' where workspace_id='${w}'`,
  );
  await expect(reserve("promptpay")).rejects.toThrow("PLAN_CAPACITY");
  const foreign = (
    await one(`select id from camera_units where workspace_id<>'${w}'`)
  ).id;
  const rows = (await as(owner, `select plan_usage() u`)) as {
    u: { cameras: { id: string }[] };
  }[];
  const ids = rows[0].u.cameras.slice(10).map((c) => c.id);
  expect(ids).toHaveLength(40);
  await as(
    owner,
    `select plan_usage('{${[...ids, foreign]}}','{${other},${owner}}')`,
  );
  expect(
    await as(old, "select id from camera_units where active"),
  ).toHaveLength(1);
  expect(
    await as(owner, "select jsonb_array_length(plan_usage()->'members') n"),
  ).toEqual([{ n: 2 }]);
  await change("trial");
  const pending = await reserve("promptpay");
  await expect(
    as(owner, `update camera_units set active=true where id='${ids[0]}'`),
  ).rejects.toThrow("CAMERA_LIMIT");
  await expect(
    as(owner, `select set_admin_active('${other}',true)`),
  ).rejects.toThrow("MEMBER_LIMIT");
  await db.exec(
    `update billing_orders set status='expired',updated_at=now()-interval '1 day' where id='${pending}'`,
  );
  await as(owner, `update camera_units set active=true where id='${ids[0]}'`);
  const id = (
    await one(
      `select (reserve_checkout('${w}','${owner}','cus','max_yearly','promptpay',1,'price')).id`,
    )
  ).id;
  await db.exec(
    `update billing_orders set provider_id=id::text where id='${id}'`,
  );
  await send(id, { plan: "max_yearly" });
  expect(
    await as(
      owner,
      "select plan,extract(year from expires_at)::int y from subscriptions",
    ),
  ).toEqual([{ plan: "max_yearly", y: 2029 }]);
});
it("excludes Pro from scheduled EMS while allowing manual refresh, and excludes expired Max", async () => {
  const shipment = randomUUID();
  await db.exec(`update bookings set delivery_name='EMS' where workspace_id<>'${w}';
 insert into booking_shipments(id,booking_id,direction,tracking_number,created_by,updated_by,workspace_id)
 select '${shipment}',id,'return','EX123456789TH','${old}','${old}',workspace_id from bookings where workspace_id<>'${w}' limit 1;`);
  const shop = (
    await one(
      `select workspace_id from booking_shipments where id='${shipment}'`,
    )
  ).workspace_id;
  const claim = async (scheduled: boolean) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      return (
        await tx.query(
          `select claim_tracking(null,${scheduled},100,'${shop}')->>'reason' as reason`,
        )
      ).rows[0];
    });
  await db.exec(
    `update subscriptions set plan='yearly',status='active',starts_at=now(),expires_at=now()+interval '1 year' where workspace_id='${shop}'`,
  );
  expect(await claim(true)).toEqual({ reason: "empty" });
  expect(await claim(false)).toEqual({ reason: null });
  await db.exec(
    `update tracking_control set available_at=now();update subscriptions set plan='max_monthly' where workspace_id='${shop}'`,
  );
  expect(await claim(true)).toEqual({ reason: null });
  await db.exec(
    `update tracking_control set available_at=now();update subscriptions set status='expired' where workspace_id='${shop}'`,
  );
  expect(await claim(true)).toEqual({ reason: "empty" });
});
