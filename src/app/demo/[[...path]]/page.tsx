import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { CalendarView } from "@/components/calendar-view";
import { CatalogView } from "@/components/catalog-view";
import { DashboardView } from "@/components/dashboard-view";
import { ExportView } from "@/components/export-view";
import { AdminsView } from "@/components/admins-view";
import { demoCatalog, demoBookings, demoShipments } from "@/lib/demo";
import { TrackingDashboard } from "@/components/tracking-dashboard";
import { validDate, todayBangkok } from "@/lib/dates";
import { selection, type Query } from "@/lib/financial/date-range";
import { demoSource } from "@/lib/financial/demo";
import { FinancialView } from "@/components/financial/view";
export const dynamic = "force-dynamic";
export default async function DemoPage({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Query>;
}) {
  if (process.env.MQS_DEMO_MODE !== "true") notFound();
  const { path } = await params;
  const route = path?.join("/") ?? "";
  const query = await searchParams;
  const { date } = query;
  const initialDate =
    typeof date === "string" && validDate(date) ? date : undefined;
  const bookings = demoBookings();
  let content;
  switch (route) {
    case "financial": {
      const today = todayBangkok();
      content = (
        <FinancialView
          filters={selection(query, today)}
          demo={demoSource(today)}
        />
      );
      break;
    }
    case "tracking":
      content = (
        <TrackingDashboard bookings={bookings} demo={demoShipments(bookings)} />
      );
      break;
    case "":
      content = (
        <CalendarView
          key={`calendar-${initialDate}-${query.booking}`}
          initialBooking={bookings.find((b) => b.id === query.booking)}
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
