import { requireAdmin } from "@/lib/auth";
import { pages } from "@/lib/data";
import type { TrackingBooking } from "@/lib/tracking";
import { TrackingDashboard } from "@/components/tracking-dashboard";

export default async function TrackingPage() {
  const { db, shop, membership } = await requireAdmin();
  const bookings = await pages<TrackingBooking>((a, b) =>
    db
      .from("bookings")
      .select(
        "id,version,reference,customer_name,address,start_date,end_date,delivery_name,days_before,days_after,status,appointment_time,return_appointment_time,booking_cameras(unit_id,model_id,model_name,unit_number,unit_code,blocked_start,blocked_end,cancelled)",
      )
      .in("status", ["booked", "dispatched"])
      .order("id")
      .range(a, b),
  );
  return (
    <TrackingDashboard
      bookings={bookings.map((b) => ({ ...b, shopName: shop.name }))}
      returnAddress={
        shop.return_address ||
        (membership.plan === "legacy"
          ? (process.env.TRACKING_RETURN_ADDRESS?.trim() ?? "")
          : "")
      }
    />
  );
}
