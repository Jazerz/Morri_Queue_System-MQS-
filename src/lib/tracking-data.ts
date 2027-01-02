import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pages } from "./data";
import type { TrackingBooking, Shipment } from "./tracking";
export function activeBookings(db: SupabaseClient) {
  return pages<TrackingBooking>((a, b) =>
    db
      .from("bookings")
      .select(
        "id,version,reference,customer_name,address,start_date,end_date,delivery_name,days_before,days_after,status,appointment_time,return_appointment_time,booking_cameras(unit_id,model_id,model_name,unit_number,unit_code,blocked_start,blocked_end,cancelled)",
      )
      .in("status", ["booked", "dispatched"])
      .order("id")
      .range(a, b),
  );
}
export function activeParcels(db: SupabaseClient) {
  return pages<Shipment>((a, b) =>
    db
      .from("booking_shipments")
      .select(
        "bookings!inner(status),id,booking_id,direction,tracking_number,revision,tracking_status,tracking_status_code,tracking_status_description,latest_location,latest_event_at,last_checked_at,sync_error,created_at,archived_at,shipment_units(unit_id)",
      )
      .in("bookings.status", ["booked", "dispatched"])
      .is("archived_at", null)
      .order("created_at")
      .order("id")
      .range(a, b),
  );
}
