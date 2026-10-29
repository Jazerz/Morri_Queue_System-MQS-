import { requireAdmin } from "@/lib/auth";
import { getCatalog } from "@/lib/data";
import { validDate } from "@/lib/dates";
import { CalendarView } from "@/components/calendar-view";

export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { db } = await requireAdmin();
  const { date } = await searchParams;
  const initialDate = date && validDate(date) ? date : undefined;
  return (
    <CalendarView
      key={initialDate}
      catalog={await getCatalog(db)}
      presentation="table"
      initialDate={initialDate}
    />
  );
}
