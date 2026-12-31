import type { Catalog } from "../types";
import { type Range, type Selection, inRange } from "./date-range";
import { demandRows, demandStats } from "./lost-demand";
import {
  type Assignment,
  recognize,
  type Rental,
  satang,
  timeline,
} from "./revenue";
import type { Category, Expense, Demand } from "./validation";

export type Inventory = Pick<Catalog, "models" | "units" | "rates">;
export type Records = {
  expense_categories: Category[];
  expenses: Expense[];
  lost_demands: Demand[];
};
export type Source = Records & Inventory & { assignments: Assignment[] };

export const expenseTotal = (rows: Expense[]) =>
  rows.reduce((sum, e) => (e.voided_at ? sum : sum + satang(e.amount)), 0);
export function period(source: Source, range: Range, today: string) {
  const rentals = recognize(source.assignments, range, today);
  const expenses = source.expenses.filter(
    (e) => !e.voided_at && inRange(e.expense_date, range),
  );
  const revenue = rentals.reduce((sum, r) => sum + r.revenue, 0);
  const cost = expenseTotal(expenses);
  return {
    rentals,
    expenses,
    totals: { revenue, cost, profit: revenue - cost },
  };
}
export function cameras(source: Source, periodData: ReturnType<typeof period>) {
  const names = new Map(source.models.map((m) => [m.id, m.name]));
  const histories = new Map<
    string,
    { rentals: Rental[]; expenses: Expense[] }
  >();
  for (const u of source.units)
    histories.set(u.id, { rentals: [], expenses: [] });
  for (const r of periodData.rentals) histories.get(r.unit_id)?.rentals.push(r);
  for (const e of periodData.expenses)
    if (e.expense_type === "camera" && e.camera_unit_id)
      histories.get(e.camera_unit_id)?.expenses.push(e);
  return source.units
    .flatMap((u) => {
      const { rentals, expenses } = histories.get(u.id)!;
      if (!u.active && !rentals.length && !expenses.length) return [];
      const revenue = rentals.reduce((sum, r) => sum + r.revenue, 0);
      const days = rentals.reduce((sum, r) => sum + r.days, 0);
      const cost = expenseTotal(expenses);
      const profit = revenue - cost;
      return [
        {
          ...u,
          model: names.get(u.model_id) ?? "ไม่ทราบรุ่น",
          revenue,
          cost,
          profit,
          days,
          count: rentals.length,
          margin: revenue ? (profit / revenue) * 100 : null,
          average: days ? Math.round(revenue / days) : null,
          rentals,
          expenses,
        },
      ];
    })
    .sort((a, b) => b.profit - a.profit || a.code.localeCompare(b.code));
}
export type Camera = ReturnType<typeof cameras>[number];
export function comparison(current: number, previous: number, inverse = false) {
  const delta = current - previous;
  const improves = inverse ? delta < 0 : delta > 0;
  const tone = delta === 0 ? "" : improves ? "positive" : "negative";
  if (!previous && delta) return { tone: "", text: "ไม่มีฐานเปรียบเทียบ" };
  if (!delta) return { tone, text: "0% จากช่วงก่อนหน้า" };
  const percent = Math.abs(delta / previous) * 100;
  return {
    tone,
    text:
      (delta > 0 ? "↑ " : "↓ ") +
      (percent < 0.1 ? "<0.1" : percent.toFixed(1)) +
      "% จากช่วงก่อนหน้า",
  };
}

export function report(data: Source, s: Selection) {
  const current = period(data, s.current, s.today);
  const missed = demandRows(
    data.lost_demands.filter((d) => inRange(d.inquiry_date, s.current)),
    data.models,
  );
  const units = cameras(data, current);
  const overview = s.tab === "overview";
  const { count, estimate, top, known } = demandStats(missed);
  return {
    catalog: {
      models: data.models,
      units: data.units,
      rates: s.tab === "demand" ? data.rates : [],
    },
    categories: data.expense_categories,
    expenses: s.tab === "expenses" ? current.expenses : [],
    cameras: s.tab === "cameras" ? units : [],
    demands: s.tab === "demand" ? missed : [],
    summary: overview
      ? {
          totals: current.totals,
          previous: period(data, s.previous, s.today).totals,
          points: timeline(s.current, current.rentals, current.expenses),
          top: units.slice(0, 3).map(({ id, model, code, profit }) => ({
            id,
            model,
            code,
            profit,
          })),
          missed: { count, estimate, top, known },
        }
      : null,
  };
}
export type Report = ReturnType<typeof report>;
