import { benefits } from "@/lib/billing/plans";
import { activeBookings, activeParcels } from "@/lib/tracking-data";
import { trackingRows, emsAlerts } from "@/lib/tracking-dashboard";
import { z } from "zod";
import { AccessError, requireAdmin } from "@/lib/auth";
import { pages } from "@/lib/data";
import { parcelSchema, type PostalEvent, type Shipment } from "@/lib/tracking";
import { syncTracking, trackingConfigured } from "@/lib/tracking-sync";

const command = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("list"),
      ids: z.array(z.uuid()).min(1).max(100),
    })
    .strict(),
  z.object({ action: z.literal("history"), id: z.uuid() }).strict(),
  z
    .object({
      action: z.literal("save"),
      target: z.uuid(),
      expected: z.number().int().positive(),
      parcel: parcelSchema,
    })
    .strict(),
  z.object({ action: z.literal("sync"), id: z.uuid().nullable() }).strict(),
]);
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(request: Request) {
  try {
    const { db, workspaceId } = await requireAdmin();
    if (
      request.headers.get("content-type")?.split(";")[0] !==
        "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      return reply({ error: "คำขอไม่ถูกต้อง" }, 403);
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return reply(
        { error: "ตรวจเลข EMS ทิศทาง และกล้องที่เลือกอีกครั้ง" },
        400,
      );
    const cmd = parsed.data;
    if (cmd.action === "list") {
      const shipments = await pages<Shipment>((a, b) =>
        db
          .from("booking_shipments")
          .select(
            "id,booking_id,direction,tracking_number,revision,tracking_status,tracking_status_code,tracking_status_description,latest_location,latest_event_at,last_checked_at,sync_error,created_at,archived_at,shipment_units(unit_id)",
          )
          .in("booking_id", cmd.ids)
          .order("created_at")
          .order("id")
          .range(a, b),
      );
      return reply({ shipments, configured: trackingConfigured() });
    }
    if (cmd.action === "history") {
      const events = await pages<PostalEvent>((a, b) =>
        db
          .from("shipment_events")
          .select("event_time,status_code,status_description,location")
          .eq("shipment_id", cmd.id)
          .order("event_time", { ascending: false })
          .order("id")
          .range(a, b),
      );
      return reply({ events });
    }
    if (cmd.action === "sync") {
      const result = await syncTracking(cmd.id, false, workspaceId);
      return reply(result, result.error ? 503 : 200);
    }
    const { error } = await db.rpc("save_shipment", {
      target: cmd.target,
      expected: cmd.expected,
      parcel: cmd.parcel,
    });
    if (error)
      return reply(
        {
          error:
            error.code === "23505"
              ? "เลขพัสดุนี้ถูกใช้แล้ว"
              : error.code === "40001"
                ? "มีการแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุด"
                : "ตรวจสอบคิวและกล้องที่เลือก แล้วลองใหม่",
        },
        409,
      );
    return reply({ message: "บันทึกเลขพัสดุแล้ว" });
  } catch (e) {
    if (e instanceof AccessError) return reply({ error: e.message }, e.status);
    return reply({ error: "เชื่อมต่อระบบพัสดุไม่สำเร็จ กรุณาลองใหม่" }, 503);
  }
}

export async function GET() {
  try {
    const { db, membership } = await requireAdmin();
    if (!benefits(membership.plan).advanced)
      return reply({ error: "ต้องใช้แพ็กเกจ Max" }, 403);
    const [bookings, shipments] = await Promise.all([
      activeBookings(db),
      activeParcels(db),
    ]);
    const now = new Date();
    const alerts = emsAlerts(trackingRows(bookings, shipments, now), now);
    return reply({ total: alerts.length, first: alerts[0] });
  } catch (e) {
    return reply(
      { error: "โหลดการแจ้งเตือนไม่สำเร็จ" },
      e instanceof AccessError ? e.status : 503,
    );
  }
}
