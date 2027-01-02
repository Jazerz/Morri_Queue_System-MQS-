import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/tracking/route";
import { POST as cron } from "@/app/api/tracking/cron/route";
import { AccessError } from "@/lib/auth";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  rpc: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  requireAdmin: mocks.admin,
  AccessError: class extends Error {
    constructor(
      public status: number,
      msg: string,
    ) {
      super(msg);
    }
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAuthAdmin: () => ({ rpc: mocks.rpc }),
}));
const id = "00000000-0000-4000-8000-000000000011";
const request = (data: unknown, token = "") =>
  new Request("https://example.org/api/tracking", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(data),
  });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.admin.mockResolvedValue({ db: { rpc: mocks.rpc } });
  vi.stubEnv("THAILAND_POST_API_TOKEN", "test");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test");
  vi.stubEnv("TRACKING_DAILY_LIMIT", "1000");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("rejects unauthorized reads and writes, arbitrary barcodes and bad cron secrets", async () => {
  mocks.admin.mockRejectedValue(new AccessError(403, "ไม่มีสิทธิ์"));
  for (const action of ["history", "list", "save", "sync"])
    expect((await POST(request({ action, id }))).status).toBe(403);
  mocks.admin.mockResolvedValue({ db: {} });
  expect(
    (await POST(request({ action: "sync", id, barcode: "EX123456789TH" })))
      .status,
  ).toBe(400);
  vi.stubEnv("TRACKING_CRON_SECRET", "x".repeat(32));
  vi.stubEnv("TRACKING_AUTO_SYNC_ENABLED", "false");
  expect((await cron(request({}, "x".repeat(32)))).status).toBe(404);
  vi.stubEnv("TRACKING_AUTO_SYNC_ENABLED", "true");
  expect((await cron(request({}, "y".repeat(32)))).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it("keeps manual sync offline when unconfigured and when quota is exhausted", async () => {
  vi.stubEnv("THAILAND_POST_API_TOKEN", "");
  const response = await POST(request({ action: "sync", id }));
  expect(response.status).toBe(503);
  expect(await response.text()).toContain("ยังไม่ได้ตั้งค่า");
  vi.stubEnv("THAILAND_POST_API_TOKEN", "test");
  mocks.rpc.mockResolvedValue({ data: { reason: "quota" } });
  expect((await POST(request({ action: "sync", id }))).status).toBe(503);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it("persists a retryable error for each claimed shipment without fabricating delivery events", async () => {
  const token = "a".repeat(32);
  vi.stubEnv("TRACKING_CRON_SECRET", token);
  vi.stubEnv("TRACKING_AUTO_SYNC_ENABLED", "true");
  mocks.rpc
    .mockResolvedValueOnce({
      data: {
        lease: "lease",
        items: [{ id, tracking_number: "EX123456789TH" }],
      },
    })
    .mockResolvedValueOnce({ data: 0 });
  mocks.fetch.mockResolvedValueOnce(
    Response.json({
      message: "blocked, your request over quota!!",
      status: false,
    }),
  );
  expect((await cron(request({}, token))).status).toBe(503);
  expect(mocks.rpc).toHaveBeenNthCalledWith(1, "claim_tracking", {
    scheduled: true,
    target: null,
    daily_cap: 1000,
  });
  expect(mocks.rpc).toHaveBeenNthCalledWith(2, "finish_tracking", {
    ticket: "lease",
    results: [{ id, error: expect.stringContaining("โควตา") }],
    provider_used: null,
    provider_cap: null,
    cooldown: 30,
  });
});
it("persists normalized scans and quota counters without forwarding receiver details", async () => {
  const barcode = "EX123456789TH";
  mocks.rpc
    .mockResolvedValueOnce({
      data: { lease: "manual", items: [{ id, tracking_number: barcode }] },
    })
    .mockResolvedValueOnce({ data: 1 });
  mocks.fetch
    .mockResolvedValueOnce(
      Response.json({
        token: "access-token",
        expire: "2035-01-01 00:00:00+07:00",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        status: true,
        response: {
          track_count: { count_number: 17, track_count_limit: 500 },
          items: {
            [barcode]: [
              {
                barcode,
                status: "501",
                status_description: "นำจ่ายสำเร็จ",
                location: "เชียงใหม่",
                status_date: "31/12/2569 09:00:00+07:00",
                receiver_name: "private-name",
              },
            ],
          },
        },
      }),
    );
  const response = await POST(request({ action: "sync", id }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ message: "อัปเดตแล้ว 1 รายการ" });
  const scan = {
    event_time: "2026-12-31T02:00:00.000Z",
    status_code: "501",
    status_description: "นำจ่ายสำเร็จ",
    location: "เชียงใหม่",
  };
  expect(mocks.rpc).toHaveBeenNthCalledWith(2, "finish_tracking", {
    ticket: "manual",
    cooldown: 0,
    provider_used: 17,
    provider_cap: 500,
    results: [{ id, events: [scan], latest: scan, status: "delivered" }],
  });
});

it("only returns in-app EMS alerts for active advanced memberships", async () => {
  const query = {
    select: () => query,
    in: () => query,
    is: () => query,
    order: () => query,
    range: () => ({ data: [], error: null }),
  };
  const from = vi.fn(() => query);
  mocks.admin.mockResolvedValue({
    db: { from },
    membership: { plan: "yearly" },
  });
  expect((await GET()).status).toBe(403);
  expect(from).not.toHaveBeenCalled();
  for (const plan of ["trial", "max_monthly", "max_yearly", "legacy"]) {
    mocks.admin.mockResolvedValue({ db: { from }, membership: { plan } });
    const result = await GET();
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ total: 0 });
  }
  expect(mocks.fetch).not.toHaveBeenCalled();
});
