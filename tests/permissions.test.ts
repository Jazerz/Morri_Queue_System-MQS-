import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFile } from "node:fs/promises";

const owner = "00000000-0000-4000-8000-000000000001";
const admin = "00000000-0000-4000-8000-000000000002";
const outsider = "00000000-0000-4000-8000-000000000003";
let db: PGlite;
beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to authenticated,anon;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text references storage.buckets(id), name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,anon;
    grant select, insert, delete on storage.objects to authenticated,anon;`);
  for (const migration of [
    "202610070001_mqs.sql",
    "202610070002_admin_owner.sql",
    "202612310002_financial.sql",
    "202701010001_camera_model_images.sql",
  ]) {
    await db.exec(await readFile(`supabase/migrations/${migration}`, "utf8"));
  }
  await db.exec(`insert into auth.users values ('${owner}','owner@example.com'),('${admin}','admin@example.com'),('${outsider}','new@example.com');
    insert into admin_members values ('${owner}','Owner',true,'owner'),('${admin}','Admin',true,'admin');
    insert into camera_models(name) values('Canon');`);
  await db.exec(
    "insert into camera_units(model_id,code,number,color) select id,'CAN01','01','ดำ' from camera_models",
  );
}, 60000);
beforeEach(async () => {
  await db.exec(
    `delete from admin_members where user_id='${outsider}'; update admin_members set active=true;`,
  );
});
it("enforces owner-only financial access, including direct requests and inactive owners", async () => {
  for (const table of ["expense_categories", "expenses", "lost_demands"]) {
    const sql = "select * from " + table;
    await expect(asUser(sql, [], "", "anon")).rejects.toThrow();
    for (const user of [admin, outsider, ""]) {
      expect((await asUser(sql, [], user)).rows).toEqual([]);
      await expect(
        asUser("insert into " + table + " default values", [], user),
      ).rejects.toThrow(/row-level security/);
    }
    await expect(asUser("delete from " + table)).rejects.toThrow();
  }
  expect((await asUser("select * from expense_categories")).rows).toHaveLength(
    10,
  );
  await db.exec(
    `update admin_members set active=false where user_id='${owner}'`,
  );
  expect((await asUser("select * from expense_categories")).rows).toEqual([]);
});
it("creates, edits, attributes and voids expenses while retaining inactive units and categories", async () => {
  const category = (
    await asUser(
      "insert into expense_categories(name) values('test') returning id",
    )
  ).rows[0] as { id: string };
  const unit = "(select id from camera_units limit 1)";
  const insert =
    "insert into expenses(category_id,title,amount,expense_type,camera_unit_id,expense_date) values($1,'test',$2,$3,$4,current_date) returning *";
  const camera = (await asUser("select id from camera_units")).rows[0] as {
    id: string;
  };
  for (const args of [
    [-1, "general", null],
    [0, "general", null],
    [1.234, "general", null],
    [1, "camera", null],
    [1, "general", camera.id],
  ]) {
    await expect(asUser(insert, [category.id, ...args])).rejects.toThrow();
  }
  await asUser(insert, [category.id, 99.99, "general", null]);
  const row = (await asUser(insert, [category.id, 100, "camera", camera.id]))
    .rows[0] as { id: string; created_at: Date };
  await expect(
    asUser("insert into expenses select * from expenses where id=$1", [row.id]),
  ).rejects.toThrow(/duplicate/);
  await asUser(
    "update expense_categories set name='renamed',active=false where id=$1",
    [category.id],
  );
  await expect(
    asUser(insert, [category.id, 1, "general", null]),
  ).rejects.toThrow("INVALID_CATEGORY");
  await asUser("update camera_units set active=false where id=" + unit);
  const edited = await asUser(
    "update expenses set amount=33.33,created_by=$2,updated_by=$2 where id=$1 returning *",
    [row.id, admin],
  );
  expect(edited.rows[0]).toMatchObject({
    created_at: row.created_at,
    created_by: owner,
    updated_by: owner,
    camera_unit_id: camera.id,
    amount: "33.33",
  });
  expect(
    (
      await asUser(
        "update expenses set voided_at=now() where id=$1 returning voided_by",
        [row.id],
      )
    ).rows[0],
  ).toEqual({ voided_by: owner });
  await expect(
    asUser("update expenses set voided_at=null where id=$1", [row.id]),
  ).rejects.toThrow("ALREADY_VOIDED");
});
it("missed inquiries are editable, never reserve cameras and cannot be submitted twice", async () => {
  const insert =
    "insert into lost_demands(id,inquiry_date,requested_model_name,rental_start_date,rental_end_date,requested_quantity,reason,estimated_amount) values($1,current_date,'Other',current_date,current_date+$2::int,$3,'missing',$4) returning *";
  for (const args of [
    [-1, 1, null],
    [1, 0, null],
    [1, 1, -1],
  ])
    await expect(asUser(insert, [owner, ...args])).rejects.toThrow();
  await asUser(insert, [owner, 1, 1, null]);
  await expect(asUser(insert, [owner, 1, 1, null])).rejects.toThrow(
    /duplicate/,
  );
  await asUser(
    "update lost_demands set camera_model_id=(select id from camera_models), requested_model_name=null,estimated_amount=200,reason='busy'",
  );
  expect((await asUser("select * from booking_cameras")).rows).toEqual([]);
  expect((await asUser("select * from bookings")).rows).toEqual([]);
  expect(
    (await asUser("update lost_demands set voided_at=now() returning *"))
      .rows[0],
  ).toMatchObject({
    voided_by: owner,
    reason: "busy",
    estimated_amount: "200",
  });
});
afterAll(async () => {
  await db?.close();
});
async function asUser(
  sql: string,
  params: unknown[] = [],
  user = owner,
  role = "authenticated",
) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      user,
    ]);
    return tx.query(sql, params);
  });
}
it("only active owners can list team emails or grant access", async () => {
  expect(
    (await asUser("select * from list_admin_members()")).rows,
  ).toHaveLength(2);
  for (const user of [admin, outsider]) {
    await expect(
      asUser("select * from list_admin_members()", [], user),
    ).rejects.toThrow("OWNER_REQUIRED");
    await expect(
      asUser("select add_admin_member('new@example.com','New')", [], user),
    ).rejects.toThrow("OWNER_REQUIRED");
    await expect(
      asUser("select set_admin_active($1,false)", [admin], user),
    ).rejects.toThrow("OWNER_REQUIRED");
  }
  await db.exec(
    `update admin_members set active=false where user_id='${owner}'`,
  );
  await expect(asUser("select * from list_admin_members()")).rejects.toThrow(
    "OWNER_REQUIRED",
  );
});
it("grants existing Auth accounts admin access without upgrading roles", async () => {
  await asUser("select add_admin_member(' NEW@example.com ','New member')");
  expect(
    (await asUser("select role,active from admin_members", [], outsider)).rows,
  ).toEqual([{ role: "admin", active: true }]);
  await expect(
    asUser("select add_admin_member('new@example.com','Again')"),
  ).rejects.toThrow();
  await expect(
    asUser("select add_admin_member('missing@example.com','Missing')"),
  ).rejects.toThrow("USER_NOT_FOUND");
  await expect(
    asUser("select add_admin_member('new@example.com',' ')"),
  ).rejects.toThrow("INVALID_NAME");
});
it("disabling access blocks existing sessions through RLS; enabling restores it", async () => {
  expect(
    (await asUser("select * from camera_models", [], admin)).rows,
  ).toHaveLength(1);
  await asUser("select set_admin_active($1,false)", [admin]);
  expect(
    (await asUser("select * from camera_models", [], admin)).rows,
  ).toHaveLength(0);
  await expect(
    asUser("insert into camera_models(name) values('Denied')", [], admin),
  ).rejects.toThrow();
  await asUser("select set_admin_active($1,true)", [admin]);
  expect(
    (await asUser("select * from camera_models", [], admin)).rows,
  ).toHaveLength(1);
});
it("protects the owner and prevents direct role escalation even for owners", async () => {
  await expect(
    asUser("select set_admin_active($1,false)", [owner]),
  ).rejects.toThrow("OWNER_PROTECTED");
  await expect(
    asUser("select add_admin_member('owner@example.com','Overwrite')"),
  ).rejects.toThrow();
  for (const user of [owner, admin]) {
    await expect(
      asUser(
        "update admin_members set role='owner' where user_id=$1",
        [admin],
        user,
      ),
    ).rejects.toThrow();
    await expect(
      asUser("delete from admin_members", [], user),
    ).rejects.toThrow();
  }
});
it("anonymous callers cannot call any membership RPC", async () => {
  for (const sql of [
    "select is_owner()",
    "select * from list_admin_members()",
    "select add_admin_member('new@example.com','New')",
    `select set_admin_active('${admin}',false)`,
  ]) {
    await expect(asUser(sql, [], "", "anon")).rejects.toThrow();
  }
});
it("restricts camera images to active admins and protects referenced images from cleanup", async () => {
  const bucket = "camera-model-images";
  const path = "af6b6355-aa43-4d8d-959d-1a83e43a2567";
  const upload =
    "insert into storage.objects (bucket_id, name) values ($1, $2)";
  const images = "select name from storage.objects where bucket_id = $1";
  const remove =
    "delete from storage.objects where bucket_id = $1 returning name";

  await expect(asUser(upload, [bucket, path], outsider)).rejects.toThrow(
    /row-level security/,
  );
  await asUser(upload, [bucket, path], admin);
  expect((await asUser(images, [bucket], admin)).rows).toEqual([
    { name: path },
  ]);
  expect((await asUser(images, [bucket], outsider)).rows).toEqual([]);
  expect((await asUser(images, [bucket], "", "anon")).rows).toEqual([]);

  await asUser(
    "update camera_models set image_path = $1 where name = 'Canon'",
    [path],
  );
  expect((await asUser(remove, [bucket], admin)).rows).toEqual([]);
  await asUser(
    "update camera_models set image_path = null where name = 'Canon'",
  );
  expect((await asUser(remove, [bucket], admin)).rows).toEqual([
    { name: path },
  ]);
});
