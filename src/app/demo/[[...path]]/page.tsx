import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { CalendarView } from "@/components/calendar-view";
import { CatalogView } from "@/components/catalog-view";
import { DashboardView } from "@/components/dashboard-view";
import { ExportView } from "@/components/export-view";
import { AdminsView } from "@/components/admins-view";
import { demoCatalog, demoBookings, demoShipments } from "@/lib/demo";
import { TrackingDashboard } from "@/components/tracking-dashboard";
import { validDate } from "@/lib/dates";
export const dynamic = "force-dynamic";
export default async function DemoPage({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<{ date?: string }>;
}) {
  if (process.env.MQS_DEMO_MODE !== "true") notFound();
  const { path } = await params;
  const route = path?.join("/") ?? "";
  const { date } = await searchParams;
  const initialDate = date && validDate(date) ? date : undefined;
  const bookings = demoBookings();
  let content;
  switch (route) {
    case "tracking":
      content = (
        <TrackingDashboard bookings={bookings} demo={demoShipments(bookings)} />
      );
      break;
    case "":
      content = (
        <CalendarView
          key={`calendar-${initialDate}`}
          catalog={demoCatalog}
          demoBookings={bookings}
          initialDate={initialDate}
        />
      );
      break;
    case "bookings":
      content = (
        <CalendarView
          key={`table-${initialDate}`}
          catalog={demoCatalog}
          demoBookings={bookings}
          presentation="table"
          initialDate={initialDate}
          calendarHref="/demo"
        />
      );
      break;
    case "inventory":
      content = <CatalogView catalog={demoCatalog} demo />;
      break;
    case "settings":
      content = <CatalogView catalog={demoCatalog} settings demo />;
      break;
    case "dashboard":
      content = <DashboardView demoBookings={bookings} />;
      break;
    case "export":
      content = <ExportView catalog={demoCatalog} demo />;
      break;
    case "admins":
      content = (
        <AdminsView
          demo
          members={[
            {
              user_id: "demo-owner",
              display_name: "Morii Owner",
              email: "owner@example.com",
              active: true,
              role: "owner",
            },
            {
              user_id: "demo-admin",
              display_name: "ทีมดูแลคิว",
              email: "team@example.com",
              active: true,
              role: "admin",
            },
          ]}
        />
      );
      break;
    default:
      notFound();
  }
  return (
    <Shell name="Morii Owner" demo isOwner>
      {content}
    </Shell>
  );
}
