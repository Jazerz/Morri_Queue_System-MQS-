import { requireAdmin } from "@/lib/auth";
import { getCatalog } from "@/lib/data";
import { CalendarView } from "@/components/calendar-view";
import { validDate } from "@/lib/dates";
export default async function CalendarPage({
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
      initialDate={initialDate}
    />
  );
}
