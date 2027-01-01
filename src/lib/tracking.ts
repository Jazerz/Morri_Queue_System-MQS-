import { z } from "zod";
import type { Booking, BookingCamera } from "./types";

export const directions = { outbound: "ขาไป", return: "ขากลับ" } as const;
export type Direction = keyof typeof directions;
export const statusLabels = {
  pending_tracking: "ยังไม่มีเลขพัสดุ",
  pending_acceptance: "รอรับเข้าระบบ",
  accepted: "รับเข้าระบบแล้ว",
  in_transit: "อยู่ระหว่างขนส่ง",
  arrived_destination: "ถึงที่ทำการปลายทาง",
  out_for_delivery: "กำลังนำจ่าย",
  delivered: "นำจ่ายสำเร็จ",
  delivery_failed: "นำจ่ายไม่สำเร็จ",
  returned_to_sender: "ตีกลับ",
  not_found: "ไม่พบข้อมูล",
  unknown: "สถานะอื่น",
} as const;
export type TrackingStatus = keyof typeof statusLabels;
export function postalStatus(code: string): TrackingStatus {
  switch (code) {
    case "101":
      return "pending_acceptance";
    case "102":
    case "103":
      return "accepted";
    case "203":
      return "returned_to_sender";
    case "206":
      return "arrived_destination";
    case "301":
    case "302":
    case "303":
      return "out_for_delivery";
    case "304":
    case "401":
    case "402":
      return "delivery_failed";
    case "501":
      return "delivered";
    default:
      return /^(20[12458]|21[1-9]|220)$/.test(code) ? "in_transit" : "unknown";
  }
}
export const isEMS = (name: string) => name.trim().toUpperCase() === "EMS";
export const normalizeTracking = (s: string) =>
  s.replace(/\s/g, "").toUpperCase();
export const barcodeSchema = z
  .string()
  .max(100)
  .transform(normalizeTracking)
  .pipe(
    z
      .string()
      .regex(/^E[A-Z]\d{9}TH$/, "กรุณากรอกเลข EMS 13 ตัว เช่น EX123456789TH"),
  );
export const parcelSchema = z
  .object({
    id: z.uuid().optional(),
    revision: z.number().int().positive().optional(),
    direction: z.enum(["outbound", "return"]),
    tracking_number: barcodeSchema,
    unit_ids: z.array(z.uuid()).min(1, "กรุณาเลือกกล้องในพัสดุ").max(200),
  })
  .refine((p) => !!p.id === !!p.revision, "กรุณาโหลดข้อมูลพัสดุใหม่");
export type ParcelInput = z.infer<typeof parcelSchema>;
export type Shipment = {
  id: string;
  booking_id: string;
  direction: Direction;
  tracking_number: string;
  revision: number;
  shipment_units: { unit_id: string }[];
  tracking_status: TrackingStatus;
  tracking_status_code: string | null;
  tracking_status_description: string | null;
  latest_location: string | null;
  latest_event_at: string | null;
  last_checked_at: string | null;
  sync_error: string | null;
  created_at: string;
  archived_at: string | null;
};
export type TrackingBooking = Pick<
  Booking,
  | "id"
  | "version"
  | "status"
  | "reference"
  | "customer_name"
  | "address"
  | "start_date"
  | "end_date"
  | "delivery_name"
  | "days_before"
  | "days_after"
  | "appointment_time"
  | "return_appointment_time"
> & {
  shopName?: string;
  booking_cameras: Pick<
    BookingCamera,
    | "unit_id"
    | "model_id"
    | "model_name"
    | "unit_number"
    | "unit_code"
    | "blocked_start"
    | "blocked_end"
    | "cancelled"
  >[];
};
export function recipientName(booking: TrackingBooking, direction: Direction) {
  return direction === "return"
    ? booking.shopName
      ? "ร้าน " + booking.shopName
      : "ร้านให้เช่า"
    : booking.customer_name;
}
export type PostalEvent = {
  event_time: string;
  status_code: string;
  status_description: string;
  location: string;
};
export const deliveredMessage = (d: Direction) =>
  d === "return" ? "พัสดุถึงร้านแล้ว รอตรวจรับ" : "พัสดุถึงลูกค้าแล้ว";
export function thaiStamp(iso: string | null) {
  return iso
    ? new Intl.DateTimeFormat("th-TH", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Bangkok",
      }).format(new Date(iso))
    : "—";
}
export function isException(s: Shipment) {
  return (
    !!s.sync_error ||
    ["104", "209", "210"].includes(s.tracking_status_code ?? "") ||
    ["delivery_failed", "returned_to_sender", "not_found"].includes(
      s.tracking_status,
    )
  );
}
