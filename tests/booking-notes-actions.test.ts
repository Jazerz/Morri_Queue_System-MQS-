import { beforeEach, expect, it, vi } from "vitest";
import { demoBookings } from "../src/lib/demo";
vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  getBooking: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  requireAdmin: mocks.requireAdmin,
  AccessError: class extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));
vi.mock("@/lib/data", () => ({ getBooking: mocks.getBooking }));
vi.mock("@/lib/supabase/server", () => ({
  configured: vi.fn(),
  supabaseServer: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { saveBookingNotes } from "../src/app/actions";
import { AccessError } from "@/lib/auth";

const samples = demoBookings();
const booking = {
  ...samples[0],
  version: 3,
  appointment_time: "14:30:00",
  return_appointment_time: "10:00:00",
  booking_cameras: [
    ...samples[0].booking_cameras,
    ...samples[1].booking_cameras,
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdmin.mockResolvedValue({ db: { rpc: mocks.rpc } });
  mocks.getBooking.mockResolvedValue(booking);
  mocks.rpc.mockResolvedValue({ data: booking.id, error: null });
});
it("checks admin access before reading or writing a note", async () => {
  mocks.requireAdmin.mockRejectedValue(new AccessError(403, "ไม่มีสิทธิ์"));
  expect(await saveBookingNotes(booking.id, 3, "หมายเหตุ")).toEqual({
    ok: false,
    error: "ไม่มีสิทธิ์",
  });
  expect(mocks.getBooking).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("accepts an omitted or empty note through the existing save_booking RPC", async () => {
  expect(await saveBookingNotes(booking.id, 3)).toEqual({
    ok: true,
    id: booking.id,
  });
  expect(mocks.rpc).toHaveBeenCalledWith("save_booking", {
    payload: expect.objectContaining({
      id: booking.id,
      expected_version: 3,
      notes: "",
    }),
  });
  expect(mocks.revalidate).toHaveBeenCalledWith("/", "layout");
});
it("retains every server-side camera, gadget, price, date and appointment while changing only notes", async () => {
  const notes = "รับกล้องก่อนเที่ยง\nเตรียมแบตเตอรี่สำรอง";
  expect((await saveBookingNotes(booking.id, 3, notes)).ok).toBe(true);
  expect(mocks.rpc).toHaveBeenCalledWith("save_booking", {
    payload: {
      id: booking.id,
      expected_version: 3,
      customer_name: booking.customer_name,
      phone: booking.phone,
      address: booking.address,
      notes,
      start_date: booking.start_date,
      end_date: booking.end_date,
      delivery_method_id: booking.delivery_method_id,
      appointment_time: "14:30:00",
      return_appointment_time: "10:00:00",
      status: booking.status,
      cameras: booking.booking_cameras.map((camera) => ({
        unit_id: camera.unit_id,
        price: camera.price,
      })),
      gadgets: booking.booking_gadgets,
    },
  });
});
it("rejects invalid IDs, versions and overlong notes before reading the booking", async () => {
  expect((await saveBookingNotes("invalid", 3, "")).ok).toBe(false);
  expect((await saveBookingNotes(booking.id, 0, "")).ok).toBe(false);
  expect((await saveBookingNotes(booking.id, 3, "ก".repeat(4001))).ok).toBe(
    false,
  );
  expect(mocks.getBooking).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("rejects stale notes before writing and handles an edit racing with the RPC", async () => {
  expect(await saveBookingNotes(booking.id, 2, "stale draft")).toMatchObject({
    ok: false,
    code: "stale",
  });
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValue({
    error: { code: "40001", message: "STALE_VERSION" },
  });
  expect(await saveBookingNotes(booking.id, 3, "draft")).toMatchObject({
    ok: false,
    code: "stale",
  });
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
