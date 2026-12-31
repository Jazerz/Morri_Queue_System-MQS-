import { requireAdmin } from "@/lib/auth";
import { getBooking, getCatalog } from "@/lib/data";
import { z } from "zod";
import { CalendarView } from "@/components/calendar-view";
import { validDate } from "@/lib/dates";
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; booking?: string }>;
}) {
  const { db } = await requireAdmin();
  const { date, booking } = await searchParams;
  const id = z.uuid().safeParse(booking);
  const initialBooking = id.success
    ? await getBooking(db, id.data).catch(() => undefined)
    : undefined;
  const initialDate = date && validDate(date) ? date : undefined;
  return (
    <CalendarView
      key={initialBooking?.id ?? initialDate}
      initialBooking={initialBooking}
      catalog={await getCatalog(db)}
      initialDate={initialDate}
    />
  );
}
