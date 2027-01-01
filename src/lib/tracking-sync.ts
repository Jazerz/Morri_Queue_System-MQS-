import "server-only";
import { z } from "zod";
import { supabaseAuthAdmin } from "./supabase/admin";
import { createPostalClient, PostalError, type Claim } from "./thailand-post";

let client: ReturnType<typeof createPostalClient> | undefined;
export function trackingConfigured() {
  return !!(
    process.env.THAILAND_POST_API_TOKEN?.trim() &&
    process.env.SUPABASE_SECRET_KEY
  );
}
export async function syncTracking(
  target: string | null,
  scheduled = false,
  workspaceId?: string,
) {
  const key = process.env.THAILAND_POST_API_TOKEN?.trim();
  const cap = z.coerce
    .number()
    .int()
    .positive()
    .max(10000)
    .safeParse(process.env.TRACKING_DAILY_LIMIT ?? 1000);
  if (!key || !trackingConfigured() || !cap.success)
    return {
      error: "ยังไม่ได้ตั้งค่าการเชื่อมต่อไปรษณีย์ไทย กรุณาติดต่อผู้ดูแลระบบ",
    };
  const db = supabaseAuthAdmin();
  const { data, error } = await db.rpc("claim_tracking", {
    target,
    scheduled,
    daily_cap: cap.data,
    ...(!scheduled && { shop_id: workspaceId }),
  });
  if (error) throw error;
  if (data.reason === "busy")
    return { error: "กำลังอัปเดตหรือเพิ่งอัปเดต กรุณารอสักครู่" };
  if (data.reason === "quota")
    return { error: "ใช้โควตาติดตามพัสดุวันนี้ครบแล้ว" };
  if (data.reason === "empty")
    return { message: "ไม่มีพัสดุที่ถึงเวลาอัปเดต กรุณาลองอีกครั้งภายหลัง" };
  const items: Claim[] = data.items;
  let results,
    track_count,
    cooldown = 0;
  try {
    client ??= createPostalClient(key);
    ({ results, track_count } = await client(items));
  } catch (e) {
    const failure =
      e instanceof PostalError ? e : new PostalError("อัปเดตพัสดุไม่สำเร็จ");
    cooldown = failure.cooldown;
    results = items.map(({ id }) => ({ id, error: failure.message }));
  }
  const saved = await db.rpc("finish_tracking", {
    ticket: data.lease,
    results,
    provider_used: track_count?.count_number ?? null,
    provider_cap: track_count?.track_count_limit ?? null,
    cooldown,
  });
  if (saved.error) throw saved.error;
  const failure = results.find((r) => r.error);
  if (failure)
    return {
      error:
        "อัปเดตสำเร็จ " +
        saved.data +
        "/" +
        items.length +
        " รายการ • " +
        failure.error,
    };
  return {
    message:
      "อัปเดตแล้ว " +
      saved.data +
      " รายการ" +
      (items.length === cap.data || items.length === 1000
        ? " • ถึงขีดจำกัดรอบนี้"
        : ""),
  };
}
