import { addDays, thaiDate } from "./dates";
import { supportsNextDayReturn } from "./booking-availability";
import { supportsAppointment } from "./preparation";
import type { Booking, BookingCamera } from "./types";

export const bookingTableColumns = [
  "รุ่นกล้อง",
  "ชื่อลูกค้า",
  "ที่อยู่",
  "วันใช้กล้อง",
  "วันคืนกล้อง",
  "การจัดส่ง",
  "สถานะ",
  "หมายเหตุ",
] as const;

export function rentalDateRange(start: string, end: string) {
  if (start === end) return thaiDate(start, true);
  if (start.slice(0, 7) === end.slice(0, 7))
    return `${Number(start.slice(8))} - ${thaiDate(end, true)}`;
  return `${thaiDate(start, true)} - ${thaiDate(end, true)}`;
}

export function cameraSchedule(booking: Booking, camera: BookingCamera) {
  return {
    dispatchDate: supportsAppointment(booking.delivery_name)
      ? booking.start_date
      : camera.blocked_start,
    returnDate: supportsNextDayReturn(booking)
      ? addDays(booking.end_date, 1)
      : booking.end_date,
  };
}

// Keep a row per physical camera, including bookings containing several models.
export function bookingTableRows(bookings: Booking[], model = "", unit = "") {
  return bookings
    .flatMap((booking) =>
      booking.booking_cameras
        .filter(
          (camera) =>
            (!model || camera.model_id === model) &&
            (!unit || camera.unit_id === unit),
        )
        .map((camera) => ({
          booking,
          camera,
          ...cameraSchedule(booking, camera),
        })),
    )
    .sort(
      (a, b) =>
        a.dispatchDate.localeCompare(b.dispatchDate) ||
        a.booking.start_date.localeCompare(b.booking.start_date) ||
        a.camera.unit_code.localeCompare(b.camera.unit_code) ||
        a.camera.id.localeCompare(b.camera.id),
    );
}
