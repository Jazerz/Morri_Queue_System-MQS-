import { createRoot } from "react-dom/client";
import { CalendarView } from "../../../src/components/calendar-view";
import {
  demoCatalog,
  demoBookings,
  demoShipments,
} from "../../../src/lib/demo";
import { TrackingDashboard } from "../../../src/components/tracking-dashboard";
import { addDays, todayBangkok } from "../../../src/lib/dates";

function InspectionScenario() {
  const tomorrow = addDays(todayBangkok(), 1);
  const booking = demoBookings()[3];
  booking.start_date = addDays(tomorrow, -5);
  booking.end_date = addDays(tomorrow, -3);
  booking.booking_cameras[0].blocked_start = addDays(booking.start_date, -2);
  booking.booking_cameras[0].blocked_end = todayBangkok();
  const next = {
    ...booking,
    id: "future",
    reference: 303,
    start_date: tomorrow,
    end_date: tomorrow,
    booking_cameras: [
      {
        ...booking.booking_cameras[0],
        booking_id: "future",
        blocked_start: tomorrow,
        blocked_end: tomorrow,
      },
    ],
    delivery_name: "นัดรับ",
    appointment_time: "11:30",
    days_before: 0,
    days_after: 0,
  };
  const [parcel] = demoShipments([booking]);
  return (
    <TrackingDashboard
      bookings={[booking, next]}
      demo={[
        parcel,
        {
          ...parcel,
          id: "back",
          direction: "return",
          tracking_number: "EA222222222TH",
        },
      ]}
    />
  );
}

const initialDate =
  new URLSearchParams(location.search).get("date") ?? undefined;
createRoot(document.getElementById("root")!).render(
  <main className="main-content">
    {location.pathname === "/test-tracking" ? (
      <InspectionScenario />
    ) : (
      <CalendarView
        catalog={demoCatalog}
        presentation={
          location.pathname === "/test-table" ? "table" : "calendar"
        }
        initialDate={initialDate}
        calendarHref="/test-workspace"
      />
    )}
  </main>,
);
