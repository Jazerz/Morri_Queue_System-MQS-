import { addDays, thaiDate, todayBangkok } from "./dates";
import { supportsAppointment } from "./preparation";
import {
  directions,
  deliveredMessage,
  isEMS,
  isException,
  type Direction,
  type TrackingBooking,
  type Shipment,
} from "./tracking";

export const riskThresholds = {
  outboundDays: 1,
  postReturnDays: 1,
  warningDays: 2,
  criticalDays: 1,
  staleHours: 48,
};
export const riskLabels = ["ปกติ", "ควรติดตาม", "เสี่ยงกระทบคิวถัดไป"];
export const returnPostingDay = (endDate: string, limits = riskThresholds) =>
  addDays(endDate, limits.postReturnDays);
export type Risk = { level: 0 | 1 | 2; reasons: string[]; upcoming?: string[] };
type Camera = TrackingBooking["booking_cameras"][number];
export type TrackingRow = {
  booking: TrackingBooking;
  direction: Direction;
  shipment?: Shipment;
  cameras: Camera[];
  risk: Risk;
  problem: boolean;
};
export const metricLabels = [
  "รอกรอกเลขพัสดุ",
  "อยู่ระหว่างขนส่งไปหาลูกค้า",
  "ลูกค้าได้รับกล้องแล้ว",
  "อยู่ระหว่างส่งคืนร้าน",
  "พัสดุถึงร้านแล้ว รอตรวจรับ",
  "พัสดุมีปัญหา",
  "เสี่ยงกระทบคิวถัดไป",
];
export function matchesMetric(row: TrackingRow, index: number) {
  const { shipment: s, direction, problem, risk } = row;
  const moving =
    s &&
    [
      "accepted",
      "in_transit",
      "arrived_destination",
      "out_for_delivery",
    ].includes(s.tracking_status);
  const delivered = s?.tracking_status === "delivered";
  return [
    !s,
    moving && direction === "outbound",
    delivered && direction === "outbound",
    moving && direction === "return",
    delivered && direction === "return",
    problem,
    risk.level === 2,
  ][index];
}
export function countMetrics(rows: TrackingRow[]) {
  return metricLabels.map((_, index) => {
    const matched = rows.filter((r) => matchesMetric(r, index));
    return index === 0 || index === 6
      ? new Set(matched.map((r) => r.booking.id)).size
      : matched.length;
  });
}
export function trackingRows(
  bookings: TrackingBooking[],
  shipments: Shipment[],
  now = new Date(),
  limits = riskThresholds,
  advanced = true,
) {
  const today = todayBangkok(now);
  const active = bookings
    .filter((b) => b.status === "booked" || b.status === "dispatched")
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  const next = new Map<
    string,
    { day: string; time: string; reference: number }
  >();
  const groups = new Map<string, Shipment[]>();
  for (const s of shipments) {
    if (s.archived_at) continue;
    const group = groups.get(s.booking_id) ?? [];
    group.push(s);
    groups.set(s.booking_id, group);
  }
  const rows: TrackingRow[] = [];
  // Walk from latest rental backwards so each unit points at its next real reservation.
  for (const b of active) {
    const cameras = b.booking_cameras.filter((c) => !c.cancelled);
    if (isEMS(b.delivery_name))
      for (const direction of Object.keys(directions) as Direction[]) {
        const parcels = (groups.get(b.id) ?? []).filter(
          (s) => s.direction === direction,
        );
        const covered = new Set<string>();
        function add(units: Camera[], s?: Shipment) {
          const risk: Risk = { level: 0, reasons: [] };
          const warn = (reason: string, critical = false) => {
            risk.level = critical || risk.level === 2 ? 2 : 1;
            risk.reasons.push(reason);
          };
          const done = s?.tracking_status === "delivered";
          if (s && isException(s))
            warn(
              s.sync_error
                ? "ซิงก์ไม่สำเร็จ ตรวจสอบสถานะล่าสุด"
                : "ตรวจสอบเหตุขัดข้องกับไปรษณีย์ • " +
                    (s.tracking_status_description ?? "ไม่พบข้อมูล"),
            );
          if (
            s &&
            !done &&
            s.tracking_status !== "returned_to_sender" &&
            now.getTime() - Date.parse(s.latest_event_at ?? s.created_at) >=
              limits.staleHours * 3600000
          )
            warn("ไม่มีความเคลื่อนไหวในระบบ " + limits.staleHours + " ชั่วโมง");
          if (
            direction === "outbound" &&
            !done &&
            b.start_date <= addDays(today, limits.outboundDays)
          )
            warn(
              "ยังไม่ยืนยันว่าถึงลูกค้า • เริ่มเช่า " + thaiDate(b.start_date),
            );
          if (direction === "return") {
            const postDay = returnPostingDay(b.end_date, limits);
            if (!s && postDay < today)
              warn("เลยกำหนดส่งคืน " + thaiDate(postDay) + " ยังไม่มีเลข");
            for (const cam of units) {
              const queue = next.get(cam.unit_id);
              const name = cam.model_name + " #" + cam.unit_number;
              if (!done && cam.blocked_end < today)
                warn(name + " เลยวันเผื่อคืน " + thaiDate(cam.blocked_end));
              if (queue && queue.day <= addDays(today, limits.warningDays)) {
                const issue = done
                  ? "รอตรวจรับ"
                  : s
                    ? "ยังไม่ยืนยันว่าถึงร้าน"
                    : "ยังไม่มีเลขขากลับ";
                const warning =
                  name +
                  " " +
                  issue +
                  " • คิว MQS-" +
                  queue.reference +
                  " ต้องส่ง " +
                  thaiDate(queue.day, true) +
                  queue.time;
                (risk.upcoming ??= []).push(warning);
                warn(warning, queue.day <= addDays(today, limits.criticalDays));
              }
            }
          }
          if (s && units.length !== s.shipment_units.length)
            warn("กล้องในคิวเปลี่ยนไป กรุณาตรวจรายการพัสดุ");
          rows.push({
            booking: b,
            direction,
            shipment: s,
            cameras: units,
            risk: advanced ? risk : { level: 0, reasons: [] },
            problem: !!s && isException(s),
          });
        }
        for (const s of parcels) {
          const units = cameras.filter((c) =>
            s.shipment_units.some((u) => u.unit_id === c.unit_id),
          );
          units.forEach((c) => covered.add(c.unit_id));
          add(units, s);
        }
        const missing = cameras.filter((c) => !covered.has(c.unit_id));
        if (missing.length) add(missing);
      }
    for (const c of cameras) {
      const appointment = supportsAppointment(b.delivery_name);
      next.set(c.unit_id, {
        day: appointment ? b.start_date : c.blocked_start,
        time:
          appointment && b.appointment_time
            ? " " + b.appointment_time.slice(0, 5) + " น."
            : "",
        reference: b.reference,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      b.risk.level - a.risk.level ||
      a.booking.start_date.localeCompare(b.booking.start_date),
  );
}

// One actionable notification per active parcel or missing return group.
// A delivered return still needs inspection before the next rental.
export function emsAlerts(rows: TrackingRow[], now = new Date()) {
  const today = todayBangkok(now);
  return rows
    .flatMap(({ shipment: s, booking: b, direction, cameras, risk }) => {
      const delivered = s?.tracking_status === "delivered";
      const late =
        direction === "return" &&
        !delivered &&
        ((!s && returnPostingDay(b.end_date) < today) ||
          cameras.some((cam) => cam.blocked_end < today));
      const next = direction === "return" ? (risk.upcoming ?? []) : [];
      const messages: string[] = [];
      if (next.length) messages.push("เสี่ยงกระทบคิวถัดไป", ...next);
      if (late)
        messages.push(
          s
            ? "เลยวันเผื่อคืน ยังไม่ยืนยันว่าถึงร้าน"
            : "เลยกำหนดส่งคืน ยังไม่มีเลข EMS",
        );
      if (
        delivered &&
        (direction === "return" ||
          !s.latest_event_at ||
          todayBangkok(new Date(s.latest_event_at)) >= addDays(today, -1))
      )
        messages.push(deliveredMessage(direction));
      if (!messages.length) return [];
      const units = cameras
        .map((c) => c.model_name + " #" + c.unit_number)
        .join(", ");
      return [
        {
          id: s?.id ?? b.id + direction,
          title: "MQS-" + b.reference + (units ? " · " + units : ""),
          detail: messages.join(" · "),
          urgent: late || next.length > 0,
        },
      ];
    })
    .sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
