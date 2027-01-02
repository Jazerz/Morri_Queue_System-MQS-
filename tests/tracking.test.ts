import { afterEach, expect, it, vi } from "vitest";
import {
  barcodeSchema,
  parcelSchema,
  postalStatus,
  thaiStamp,
} from "@/lib/tracking";
import {
  emsAlerts,
  trackingRows,
  countMetrics,
} from "@/lib/tracking-dashboard";
import { demoBookings, demoShipments } from "@/lib/demo";
import { addDays } from "@/lib/dates";
import {
  createPostalClient,
  parseEvents,
  providerTime,
} from "@/lib/thailand-post";
vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const barcode = "EX123456789TH";
const items = [{ id: "1", tracking_number: barcode }];
const event = {
  barcode,
  status: "103",
  status_description: "รับฝาก",
  location: "ปณ.",
  status_date: "31/12/2569 23:00:01+07:00",
  receiver_name: "private",
};
const auth = () =>
  Response.json({ expire: "2035-01-01 00:00:00+07:00", token: "access" });
const response = () =>
  Response.json({
    status: true,
    response: {
      items: { [barcode]: [event] },
      track_count: { count_number: 123, track_count_limit: 900 },
    },
  });
it("accepts pasted Thai EMS only and validates direction", () => {
  expect(barcodeSchema.parse(" ex 123456 789 th ")).toBe(barcode);
  for (const bad of [
    "",
    "EX123TH",
    "EX123456789US",
    "RR123456789TH",
    "EX123456789TH!",
  ])
    expect(barcodeSchema.safeParse(bad).success).toBe(false);
  const p = {
    direction: "return",
    tracking_number: barcode,
    unit_ids: [demoBookings()[0].booking_cameras[0].unit_id],
  };
  expect(parcelSchema.safeParse(p).success).toBe(true);
  expect(parcelSchema.safeParse({ ...p, direction: "wrong" }).success).toBe(
    false,
  );
});
it("maps postal codes, preserving unrecognized states", () => {
  expect(
    ["101", "103", "201", "203", "206", "301", "401", "501", "999"].map(
      postalStatus,
    ),
  ).toEqual([
    "pending_acceptance",
    "accepted",
    "in_transit",
    "returned_to_sender",
    "arrived_destination",
    "out_for_delivery",
    "delivery_failed",
    "delivered",
    "unknown",
  ]);
});
it("converts Buddhist dates, deduplicates scans, strips personal fields and rejects impossible dates", () => {
  expect(providerTime(event.status_date)).toBe("2026-12-31T16:00:01.000Z");
  expect(thaiStamp("2026-12-31T17:00:01Z")).toContain("2570");
  expect(() => providerTime("31/02/2569 08:00:00+07:00")).toThrow();
  const events = parseEvents(
    [
      event,
      event,
      { ...event, status: "501", status_date: "01/01/2570 08:00:00+07:00" },
    ],
    barcode,
  );
  expect(events).toHaveLength(2);
  expect(events[0].status_code).toBe("501");
  expect(events[1]).not.toHaveProperty("receiver_name");
});
it("batches, reuses the token, refreshes on rejection and expires on the provider clock", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01"));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ expire: "2026-01-02 00:00:00+07:00", token: "first" }),
    )
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(new Response("", { status: 401 }))
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(response());
  vi.stubGlobal("fetch", fetch);
  const client = createPostalClient("secret");
  const data = await client([
    ...items,
    { id: "2", tracking_number: "EA123456789TH" },
  ]);
  expect(data.results[0].status).toBe("accepted");
  expect(data.results[1].error).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    barcode: [barcode, "EA123456789TH"],
    language: "TH",
    status: "all",
  });
  expect(fetch.mock.calls[1][1].headers.Authorization).toBe("Token first");
  await client(items);
  expect(fetch).toHaveBeenCalledTimes(3);
  vi.setSystemTime(new Date("2026-01-03"));
  await client(items);
  expect(fetch).toHaveBeenCalledTimes(7);
});
it("distinguishes explicit empty scans from missing or malformed items", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(
      Response.json({ status: true, response: { items: { [barcode]: [] } } }),
    )
    .mockResolvedValueOnce(Response.json({ status: true, response: {} }));
  vi.stubGlobal("fetch", fetch);
  const client = createPostalClient("secret");
  expect((await client(items)).results[0].status).toBe("not_found");
  await expect(client(items)).rejects.toThrow(/ไม่สมบูรณ์/);
});
it("renews an expired token once on a provider error envelope and respects HTTP-date cooldowns", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T00:00:00Z"));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(
      Response.json({ status: false, message: "Token expired" }),
    )
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "Wed, 30 Dec 2026 00:03:00 GMT" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const client = createPostalClient("secret");
  expect((await client(items)).results[0].status).toBe("accepted");
  await expect(client(items)).rejects.toMatchObject({ cooldown: 180 });
  expect(fetch).toHaveBeenCalledTimes(5);
});
it.each([429, 200, 500, 0])(
  "handles quota, downtime and timeout (%i)",
  async (status) => {
    const fetch = vi.fn().mockResolvedValueOnce(auth());
    if (status)
      fetch.mockResolvedValueOnce(
        Response.json({ message: "over quota", status: false }, { status }),
      );
    else
      fetch.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    vi.stubGlobal("fetch", fetch);
    await expect(createPostalClient("secret")(items)).rejects.toMatchObject({
      cooldown: 30,
    });
    expect(fetch.mock.calls[1][1].signal).toBeInstanceOf(AbortSignal);
  },
);
it("calculates next dispatch from saved unit buffers, ignores cancelled queues, and flags inspection", () => {
  const b = demoBookings()[3],
    cam = b.booking_cameras[0];
  const when = (days: number) =>
    new Date(addDays(b.end_date, days) + "T09:00:00+07:00");
  const next = {
    ...b,
    id: "next",
    reference: 800,
    start_date: addDays(b.end_date, 5),
    end_date: addDays(b.end_date, 6),
    booking_cameras: [{ ...cam, blocked_start: addDays(b.end_date, 3) }],
  };
  const cancelled = {
    ...next,
    id: "cancel",
    reference: 801,
    status: "cancelled" as const,
    start_date: addDays(b.end_date, 4),
  };
  const s = demoShipments([b])[0];
  const result = trackingRows(
    [b, cancelled, next],
    [s, { ...s, direction: "return", id: "ret" }],
    when(2),
  );
  const row = result.find((r) => r.booking === b && r.direction === "return")!;
  expect(row.risk.level).toBe(2);
  const alert = emsAlerts(result, when(2))[0];
  expect(alert.detail).toContain("MQS-800");
  expect(alert.detail).toContain("พัสดุถึงร้านแล้ว");
  expect(alert.urgent).toBe(true);
  expect(
    emsAlerts(trackingRows([b], [], when(4)), when(4))[0].detail,
  ).toContain("เลยกำหนดส่งคืน");
  expect(
    trackingRows([b, next], [s], when(2), undefined, false).every(
      (r) => r.risk.level === 0,
    ),
  ).toBe(true);
  expect(row.risk.reasons.join()).toContain("รอตรวจรับ • คิว MQS-800");
  expect(row.risk.reasons.join()).not.toContain("801");
  const missing = trackingRows([b, next], [s], when(2)).find(
    (r) => r.booking === b && r.direction === "return",
  )!;
  expect(missing.risk.reasons.join()).toContain("ยังไม่มีเลข");
  const pickup = {
    ...next,
    delivery_name: "นัดรับ",
    appointment_time: "11:30",
  };
  expect(
    trackingRows([b, pickup], [s], when(4))[0].risk.reasons.join(),
  ).toContain("11:30");
  expect(trackingRows([b], [s], when(0)).every((r) => !r.risk.level)).toBe(
    true,
  );
});
it("counts parcels once across cameras and flags stalled outbound near rental start", () => {
  const b = demoBookings()[3];
  b.booking_cameras.push(demoBookings()[4].booking_cameras[0]);
  const s = {
    ...demoShipments([b])[0],
    tracking_status: "in_transit" as const,
    latest_event_at: addDays(b.start_date, -4) + "T07:00:00Z",
  };
  const rows = trackingRows(
    [b],
    [s],
    new Date(b.start_date + "T09:00:00+07:00"),
  );
  expect(countMetrics(rows)).toEqual([1, 1, 0, 0, 0, 0, 0]);
  expect(rows[0].risk.level).toBe(1);
  expect(rows[0].risk.reasons.join()).toContain("48");
});
