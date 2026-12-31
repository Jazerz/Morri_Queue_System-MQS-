import { addDays, monthRange, rentalDays, thaiDate } from "../dates";
import type { Booking, BookingCamera } from "../types";
import type { Range } from "./date-range";

export type Assignment = Pick<
  BookingCamera,
  "unit_id" | "price" | "cancelled"
> & {
  bookings: Pick<
    Booking,
    "id" | "reference" | "start_date" | "end_date" | "status"
  >;
};
export const satang = (amount: number) => Math.round(amount * 100);
const currency = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
});
export const baht = (cents: number) =>
  currency.format(cents / 100).replace(/\.00$/, "");

export function recognize(rows: Assignment[], range: Range, today: string) {
  const seen = new Set<string>();
  return rows.flatMap(({ bookings: b, unit_id, price, cancelled }) => {
    if (
      !b ||
      cancelled ||
      (b.status !== "dispatched" && b.status !== "returned")
    )
      return [];
    const key = b.id + ":" + unit_id;
    const totalDays = rentalDays(b.start_date, b.end_date);
    const start = b.start_date > range.start ? b.start_date : range.start;
    const end = [b.end_date, range.end, today].sort()[0];
    const days = rentalDays(start, end);
    if (!days || !totalDays || seen.has(key)) return [];
    seen.add(key);
    const amount = Number.isFinite(price) && price >= 0 ? satang(price) : 0;
    // Allocate the indivisible satang to the first service days, before clipping.
    const daily = Math.floor(amount / totalDays);
    const offset = rentalDays(b.start_date, start) - 1;
    const extra = Math.max(0, Math.min(days, (amount % totalDays) - offset));
    return [
      {
        unit_id,
        id: b.id,
        reference: b.reference,
        bookingStart: b.start_date,
        start,
        end,
        days,
        daily,
        extra,
        revenue: daily * days + extra,
      },
    ];
  });
}
export type Rental = ReturnType<typeof recognize>[number];

export function timeline(
  range: Range,
  rentals: Rental[],
  expenses: { expense_date: string; amount: number }[],
) {
  const days = rentalDays(range.start, range.end);
  const group = days <= 35 ? "day" : days <= 120 ? "week" : "month";
  const buckets = new Map<
    string,
    { label: string; revenue: number; expenses: number }
  >();
  const key = (date: string) =>
    group === "month"
      ? date.slice(0, 7)
      : group === "week"
        ? String(Math.floor((rentalDays(range.start, date) - 1) / 7))
        : date;
  const month = new Intl.DateTimeFormat("th-TH", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
  for (let day = range.start; days && day <= range.end;) {
    const remaining = rentalDays(day, range.end);
    const step =
      group === "month"
        ? rentalDays(
            day,
            day.slice(0, 7) === range.end.slice(0, 7)
              ? range.end
              : monthRange(day).end,
          )
        : group === "week"
          ? 7
          : 1;
    const label =
      group === "month"
        ? month.format(new Date(day))
        : group === "week"
          ? thaiDate(day) +
            " – " +
            thaiDate(addDays(day, Math.min(7, remaining) - 1))
          : thaiDate(day);
    buckets.set(key(day), { label, revenue: 0, expenses: 0 });
    if (step >= remaining) break;
    day = addDays(day, step);
  }
  for (const r of rentals)
    for (let i = 0; i < r.days; i++) {
      const bucket = buckets.get(key(addDays(r.start, i)))!;
      bucket.revenue += r.daily + Number(i < r.extra);
    }
  for (const e of expenses)
    buckets.get(key(e.expense_date))!.expenses += satang(e.amount);
  return [...buckets.values()];
}
