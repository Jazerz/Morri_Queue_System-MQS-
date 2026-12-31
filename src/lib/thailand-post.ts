import "server-only";
import { z } from "zod";
import { validDate } from "./dates";
import { barcodeSchema, postalStatus, type PostalEvent } from "./tracking";

const base = "https://trackapi.thailandpost.co.th/post/api/v1/";
const invalid = "ข้อมูลจากไปรษณีย์ไม่สมบูรณ์ กรุณาลองใหม่";
export class PostalError extends Error {
  constructor(
    message: string,
    readonly cooldown = 0,
    readonly unauthorized = false,
  ) {
    super(message);
  }
}
export function providerTime(value: string) {
  const thai = /^(\d{2})\/(\d{2})\/(\d{4}) (.+)$/.exec(value);
  const iso = thai
    ? String(Number(thai[3]) - (+thai[3] >= 2400 ? 543 : 0)) +
      "-" +
      thai[2] +
      "-" +
      thai[1] +
      "T" +
      thai[4]
    : value.replace(" ", "T");
  if (
    !validDate(iso.slice(0, 10)) ||
    !/T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d\d:\d\d)?$/.test(iso)
  )
    throw new PostalError(invalid);
  const timestamp = Date.parse(
    /(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "+07:00",
  );
  if (!Number.isFinite(timestamp)) throw new PostalError(invalid);
  return new Date(timestamp).toISOString();
}
const scan = z.object({
  barcode: z.string(),
  status: z.string().trim().min(1).max(16),
  status_description: z.string().trim().min(1).max(500),
  location: z.string().trim().max(300).nullish(),
  status_date: z.string(),
});
export function parseEvents(raw: unknown, barcode: string) {
  const rows = z.array(scan).safeParse(raw);
  if (!rows.success) throw new PostalError(invalid);
  const events = new Map<string, PostalEvent>();
  for (const row of rows.data) {
    if (row.barcode !== barcode) throw new PostalError(invalid);
    const event = {
      event_time: providerTime(row.status_date),
      status_code: row.status,
      status_description: row.status_description,
      location: row.location ?? "",
    };
    events.set(
      JSON.stringify([event.event_time, event.status_code, event.location]),
      event,
    );
  }
  return [...events.values()].sort(
    (a, b) =>
      b.event_time.localeCompare(a.event_time) ||
      Number(b.status_code === "501") - Number(a.status_code === "501"),
  );
}
const count = z.number().int().min(0).max(2147483647);
const envelope = z.object({
  status: z.literal(true),
  response: z.object({
    items: z.record(z.string(), z.unknown()),
    track_count: z
      .object({ count_number: count, track_count_limit: count })
      .nullish(),
  }),
});
export type Claim = { id: string; tracking_number: string };
export function createPostalClient(key: string) {
  let token: { value: string; expiry: number } | undefined;
  let generating: Promise<string> | undefined;
  async function post(
    path: "authenticate/token" | "track",
    secret: string,
    barcode?: string[],
  ) {
    try {
      const response = await fetch(base + path, {
        method: "POST",
        headers: {
          Authorization: "Token " + secret,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        body: barcode
          ? JSON.stringify({ status: "all", language: "TH", barcode })
          : undefined,
      });
      if ([401, 403].includes(response.status))
        throw new PostalError("ตรวจสอบโทเคนไปรษณีย์ไทย", 0, true);
      const limited = () => {
        const retry = response.headers.get("retry-after")?.trim() ?? "";
        const seconds = /^\d+$/.test(retry)
          ? Number(retry)
          : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
        return new PostalError(
          "เกินโควตาไปรษณีย์ กรุณารอก่อนลองใหม่",
          Math.max(30, Math.min(86400, seconds || 0)),
        );
      };
      if (response.status === 429) throw limited();
      if (!response.ok)
        throw new PostalError("ไปรษณีย์ไทยไม่พร้อมให้บริการ กรุณาลองใหม่", 30);
      const data = await response.json();
      if (data?.status === false && /quota|blocked/i.test(data.message))
        throw limited();
      if (
        path === "track" &&
        data?.status === false &&
        /token/i.test(data.message) &&
        /expir|invalid/i.test(data.message)
      )
        throw new PostalError("ตรวจสอบโทเคนไปรษณีย์ไทย", 0, true);
      return data as unknown;
    } catch (e) {
      if (e instanceof PostalError) throw e;
      if (e instanceof SyntaxError) throw new PostalError(invalid);
      throw new PostalError(
        "ติดต่อไปรษณีย์ไทยไม่ได้หรือหมดเวลา กรุณาลองใหม่",
        30,
      );
    }
  }
  async function generate() {
    const auth = z
      .object({ token: z.string().min(1), expire: z.string() })
      .safeParse(await post("authenticate/token", key));
    if (!auth.success) throw new PostalError(invalid);
    const expiry = Date.parse(providerTime(auth.data.expire));
    if (expiry <= Date.now()) throw new PostalError(invalid);
    token = { value: auth.data.token, expiry };
    return token.value;
  }
  function access() {
    if (token && token.expiry > Date.now() + 60000) return token.value;
    return (generating ??= generate().finally(() => {
      generating = undefined;
    }));
  }
  return async (items: Claim[]) => {
    const barcodes = z
      .array(barcodeSchema)
      .min(1)
      .max(1000)
      .parse([...new Set(items.map((i) => i.tracking_number))]);
    const value = await access();
    let raw;
    try {
      raw = await post("track", value, barcodes);
    } catch (e) {
      if (!(e instanceof PostalError && e.unauthorized)) throw e;
      if (token?.value === value) token = undefined;
      raw = await post("track", await access(), barcodes);
    }
    const parsed = envelope.safeParse(raw);
    if (!parsed.success) throw new PostalError(invalid);
    const { items: scans, track_count } = parsed.data.response;
    const results = items.map(({ id, tracking_number }) => {
      try {
        const events = parseEvents(scans[tracking_number], tracking_number);
        const latest =
          events.find((event) => event.status_code !== "901") ?? events[0];
        return {
          id,
          events,
          latest,
          status: latest ? postalStatus(latest.status_code) : "not_found",
        };
      } catch {
        return { id, error: invalid };
      }
    });
    return { results, track_count };
  };
}
