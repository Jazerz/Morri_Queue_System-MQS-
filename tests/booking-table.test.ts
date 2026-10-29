import { describe, expect, it } from "vitest";
import {
  bookingTableRows,
  cameraSchedule,
  rentalDateRange,
} from "../src/lib/booking-table";
import { demoBookings, demoCatalog } from "../src/lib/demo";

describe("booking table schedules", () => {
  it("shows the inclusive rental period, including same-day, month and year boundaries", () => {
    expect(rentalDateRange("2026-10-01", "2026-10-02")).toBe(
      "1 - 2 ตุลาคม 2569",
    );
    expect(rentalDateRange("2026-10-04", "2026-10-04")).toBe("4 ตุลาคม 2569");
    expect(rentalDateRange("2026-10-31", "2026-11-02")).toBe(
      "31 ตุลาคม 2569 - 2 พฤศจิกายน 2569",
    );
    expect(rentalDateRange("2026-12-31", "2027-01-02")).toBe(
      "31 ธันวาคม 2569 - 2 มกราคม 2570",
    );
  });
  it("uses saved shipping buffers and preserves the rental end for EMS", () => {
    const booking = demoBookings().find((b) => b.delivery_name === "EMS")!;
    const camera = {
      ...booking.booking_cameras[0],
      blocked_start: "2026-12-29",
    };
    expect(cameraSchedule(booking, camera)).toEqual({
      dispatchDate: "2026-12-29",
      returnDate: booking.end_date,
    });
  });

  it("shows pickup and messenger handovers with the next-day return across years", () => {
    for (const delivery_name of ["นัดรับ", "แมสจากคอน", "แมสจากอ้อม"]) {
      const booking = {
        ...demoBookings()[0],
        start_date: "2026-12-30",
        end_date: "2026-12-31",
        delivery_name,
        days_before: 0,
        days_after: 0,
      };
      expect(cameraSchedule(booking, booking.booking_cameras[0])).toEqual({
        dispatchDate: "2026-12-30",
        returnDate: "2027-01-01",
      });
    }
  });

  it("keeps every camera in mixed-model queues and filters by model and unit", () => {
    const bookings = demoBookings();
    const first = bookings[0];
    const second = bookings.find(
      (b) =>
        b.booking_cameras[0].model_id !== first.booking_cameras[0].model_id,
    )!;
    const mixed = {
      ...first,
      booking_cameras: [...first.booking_cameras, ...second.booking_cameras],
    };
    expect(bookingTableRows([mixed])).toHaveLength(2);
    const rows = bookingTableRows([mixed], second.booking_cameras[0].model_id);
    expect(rows).toHaveLength(1);
    expect(rows[0].booking.id).toBe(first.id);
    expect(rows[0].camera.unit_id).toBe(second.booking_cameras[0].unit_id);
    expect(bookingTableRows([mixed], demoCatalog.models[2].id)).toEqual([]);
    expect(
      bookingTableRows([mixed], "", first.booking_cameras[0].unit_id),
    ).toHaveLength(1);
  });

  it("sorts by dispatch rather than rental date without mutating or dropping cancelled history", () => {
    const first = demoBookings()[0];
    const camera = first.booking_cameras[0];
    const pickup = {
      ...first,
      start_date: "2026-10-10",
      end_date: "2026-10-10",
    };
    const ems = {
      ...first,
      id: "ems",
      status: "cancelled" as const,
      start_date: "2026-10-11",
      end_date: "2026-10-11",
      delivery_name: "EMS",
      days_before: 2,
      booking_cameras: [
        { ...camera, id: "ems-camera", blocked_start: "2026-10-09" },
      ],
    };
    const bookings = [pickup, ems];
    expect(bookingTableRows(bookings).map((r) => r.booking.id)).toEqual([
      "ems",
      pickup.id,
    ]);
    expect(bookings[0]).toBe(pickup);
  });
});
