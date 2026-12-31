import { addDays, monthRange, rentalDays, validDate } from "../dates";

export const tabs = {
  overview: "ภาพรวม",
  expenses: "รายจ่าย",
  cameras: "กำไรรายตัว",
  demand: "โอกาสเช่าที่พลาดไป",
};
export const presets = {
  today: "วันนี้",
  week: "7 วันล่าสุด",
  month: "เดือนนี้",
  last: "เดือนที่แล้ว",
  year: "ปีนี้",
  custom: "กำหนดเอง",
};
export type Range = { start: string; end: string };
export type Query = Record<string, string | string[] | undefined>;
export function selection(query: Query, today: string) {
  const tab =
    typeof query.tab === "string" && Object.hasOwn(tabs, query.tab)
      ? (query.tab as keyof typeof tabs)
      : "overview";
  const preset =
    typeof query.range === "string" && Object.hasOwn(presets, query.range)
      ? (query.range as keyof typeof presets)
      : "month";
  const month = monthRange(today);
  const last = monthRange(addDays(month.start, -1));
  let current: Range = { start: month.start, end: today };
  let invalid = false;
  if (preset === "today" || preset === "week")
    current = { start: addDays(today, preset === "week" ? -6 : 0), end: today };
  if (preset === "year")
    current = { start: today.slice(0, 4) + "-01-01", end: today };
  if (preset === "last") current = last;
  if (preset === "custom") {
    const { start, end } = query;
    if (
      typeof start === "string" &&
      typeof end === "string" &&
      rentalDays(start, end) > 0 &&
      rentalDays("0001-01-01", start) > rentalDays(start, end)
    )
      current = { start, end };
    else invalid = true;
  }
  const length = rentalDays(current.start, current.end);
  let previous = {
    start: addDays(current.start, -length),
    end: addDays(current.start, -1),
  };
  if (preset === "last") previous = monthRange(previous.end);
  if (preset === "month")
    previous = {
      start: last.start,
      end:
        today === month.end
          ? last.end
          : addDays(
              last.start,
              Math.min(length, rentalDays(last.start, last.end)) - 1,
            ),
    };
  if (preset === "year") {
    const year = String(Number(today.slice(0, 4)) - 1);
    const end = year + today.slice(4);
    previous = {
      start: year + "-01-01",
      end: validDate(end) ? end : year + "-02-28",
    };
  }
  return { tab, preset, current, previous, today, invalid };
}
export type Selection = ReturnType<typeof selection>;
export function inRange(date: string, range: Range) {
  return date >= range.start && date <= range.end;
}
