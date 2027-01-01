import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { client, revalidate } = vi.hoisted(() => ({
  client: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  configured: () => true,
  supabaseServer: client,
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
import { requireOwner } from "@/lib/auth";
import { saveFinancial } from "@/app/financial-actions";
import { loadReport } from "@/lib/financial/data";
import { selection } from "@/lib/financial/date-range";
import { demoSource } from "@/lib/financial/demo";
import type { SupabaseClient } from "@supabase/supabase-js";

const today = "2026-12-24";
const data = demoSource(today);
const input = {
  table: "expenses",
  mode: "create",
  id: data.expenses[0].id,
  values: data.expenses[0],
};
it.each([
  ["admin", 403],
  ["", 401],
] as const)(
  "rejects role '%s' before any financial read or write",
  async (role, status) => {
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({
            data: { role, active: true, workspace_id: "shop" },
          }),
          single: () => ({ data: { status: "legacy" } }),
        }),
      }),
    }));
    client.mockResolvedValue({
      auth: {
        getUser: () => ({ data: { user: role ? { id: "admin" } : null } }),
      },
      from,
    });
    await expect(requireOwner()).rejects.toMatchObject({ status });
    expect(await saveFinancial(input)).toMatchObject({ ok: false });
    expect(
      from.mock.calls.every((args) =>
        ["admin_members", "workspaces", "subscriptions"].includes(String(args)),
      ),
    ).toBe(true);
  },
);
it("authorizes an active owner, validates fields and revalidates after saving", async () => {
  const insert = vi.fn(() => ({
    select: () => ({ single: () => ({ error: null }) }),
  }));
  client.mockResolvedValue({
    auth: { getUser: () => ({ data: { user: { id: "owner" } } }) },
    from: (table: string) =>
      table === "admin_members"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: () => ({
                  data: { role: "owner", active: true, workspace_id: "shop" },
                }),
              }),
            }),
          }
        : ["workspaces", "subscriptions"].includes(table)
          ? {
              select: () => ({
                eq: () => ({ single: () => ({ data: { status: "legacy" } }) }),
              }),
            }
          : { insert },
  });
  expect(await saveFinancial({ ...input, table: "bookings" })).toMatchObject({
    ok: false,
  });
  expect(
    await saveFinancial({ ...input, values: { ...input.values, amount: -1 } }),
  ).toMatchObject({ ok: false });
  expect(insert).not.toHaveBeenCalled();
  expect(await saveFinancial(input)).toMatchObject({ ok: true });
  expect(insert).toHaveBeenCalledTimes(1);
  expect(revalidate).toHaveBeenCalledWith("/financial");
});
it("paginates assignments beyond the default API limit and keeps personal details out of the overview", async () => {
  const rows = Array.from({ length: 1003 }, (_, i) => ({
    ...data.assignments[0],
    price: 1,
    bookings: { ...data.assignments[0].bookings, id: String(i) },
  }));
  const calls: string[] = [];
  const db = {
    from: (table: string) => {
      const query = {
        select(fields: string) {
          calls.push(fields);
          return this;
        },
        order() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        in() {
          return this;
        },
        gte() {
          return this;
        },
        lte() {
          return this;
        },
        range(from: number, to: number) {
          return Promise.resolve({
            error: null,
            data:
              table === "booking_cameras"
                ? rows.slice(from, to + 1)
                : table === "camera_units"
                  ? data.units
                  : [],
          });
        },
      };
      return query;
    },
  };
  const result = await loadReport(
    db as unknown as SupabaseClient,
    selection({}, today),
  );
  expect(result.summary?.totals.revenue).toBe(100300);
  expect(calls.join(" ")).not.toMatch(/customer|phone|address|\*/);
  expect(result.cameras).toEqual([]);
  expect(result.expenses).toEqual([]);
});
