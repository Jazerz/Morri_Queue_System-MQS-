import { describe, expect, it } from "vitest";
import { selection } from "@/lib/financial/date-range";
import { demoSource } from "@/lib/financial/demo";
import {
  demandRows,
  demandStats,
  suggestedAmount,
} from "@/lib/financial/lost-demand";
import {
  baht,
  recognize,
  timeline,
  type Assignment,
} from "@/lib/financial/revenue";
import { period, cameras, report, comparison } from "@/lib/financial/report";
import { mutation } from "@/lib/financial/validation";
import { todayBangkok } from "@/lib/dates";

const today = "2027-02-20";
const january = { start: "2027-01-01", end: "2027-01-31" };
const february = { start: "2027-02-01", end: "2027-02-28" };
const assignment: Assignment = {
  unit_id: "a",
  cancelled: false,
  price: 2000,
  bookings: {
    id: "booking",
    reference: 1,
    status: "dispatched",
    start_date: "2027-01-30",
    end_date: "2027-02-02",
  },
};
const b = assignment.bookings;
describe("recognize only elapsed service days", () => {
  it("excludes EMS buffers and next-day return, splits across months, clips at Bangkok today", () => {
    const row = {
      ...assignment,
      blocked_start: "2027-01-28",
      blocked_end: "2027-02-04",
    };
    expect(recognize([row], january, today)[0]).toMatchObject({
      days: 2,
      revenue: 100000,
    });
    expect(recognize([row], february, today)[0]).toMatchObject({
      days: 2,
      revenue: 100000,
    });
    expect(recognize([row], february, "2027-02-01")[0]).toMatchObject({
      days: 1,
      revenue: 50000,
    });
    expect(recognize([row], february, "2027-01-31")).toEqual([]);
    expect(
      recognize([row], { start: "2027-02-03", end: "2027-02-04" }, today),
    ).toEqual([]);
  });
  it("preserves remainder satang across years and reflects a price correction", () => {
    const row: Assignment = {
      ...assignment,
      price: 100,
      bookings: {
        ...b,
        status: "returned",
        start_date: "2026-12-31",
        end_date: "2027-01-02",
      },
    };
    expect(recognize([row], january, today)[0].revenue).toBe(6666);
    const range = { start: "2026-12-31", end: "2027-01-03" };
    expect(
      timeline(range, recognize([row], range, today), []).map((p) => p.revenue),
    ).toEqual([3334, 3333, 3333, 0]);
    row.price = 333.33;
    expect(recognize([row], range, today)[0].revenue).toBe(33333);
    expect(baht(33333)).toBe("฿333.33");
  });
  it("counts two separate units once each, ignoring booked or cancelled rows", () => {
    const rows: Assignment[] = [
      assignment,
      assignment,
      { ...assignment, unit_id: "b", price: 1200 },
      { ...assignment, unit_id: "c", cancelled: true },
      { ...assignment, bookings: { ...b, id: "2", status: "cancelled" } },
      { ...assignment, bookings: { ...b, id: "3", status: "booked" } },
    ];
    expect(recognize(rows, january, today).map((r) => r.revenue)).toEqual([
      100000, 60000,
    ]);
  });
});
it("compares elapsed months, years, leap days, and prior equivalent ranges without nonfinite percentages", () => {
  expect(todayBangkok(new Date("2027-01-31T17:00Z"))).toBe(february.start);
  expect(selection({}, today).previous).toEqual({
    start: january.start,
    end: "2027-01-20",
  });
  expect(selection({ range: "year" }, "2028-02-29").previous.end).toBe(
    "2027-02-28",
  );
  expect(selection({ range: "last" }, today).current).toEqual(january);
  expect(selection({ range: "week" }, today).previous).toEqual({
    start: "2027-02-07",
    end: "2027-02-13",
  });
  expect(
    selection({ range: "custom", start: today, end: january.end }, today)
      .invalid,
  ).toBe(true);
  expect(comparison(300, 0).text).not.toContain("%");
  expect(comparison(0, 0).text).toContain("0%");
  expect(comparison(-100, -200).tone).toBe("positive");
  expect(comparison(101, 100, true).tone).toBe("negative");
  expect(comparison(0, 100, true).tone).toBe("positive");
});

it("reconciles the shop, charts, individual units, inactive history and general costs", () => {
  const source = demoSource(today);
  const [first, second, third] = source.units.map((u) => ({ ...u }));
  source.units = [first, { ...second, active: false }, third];
  source.assignments = [
    { ...assignment, unit_id: first.id },
    { ...assignment, unit_id: second.id, price: 10 },
  ];
  const [general, direct] = source.expenses;
  source.expenses = [
    general,
    direct,
    { ...direct, id: "2", camera_unit_id: second.id },
    { ...general, id: "3", voided_at: today },
  ];
  const current = period(source, february, today);
  const rows = cameras(source, current);
  expect(rows.map((r) => r.profit)).toEqual([80000, 0, -19500]);
  expect(rows[0]).toMatchObject({
    margin: 80,
    days: 2,
    average: 50000,
    count: 1,
  });
  expect(rows[1].margin).toBeNull();
  expect(rows[2].active).toBe(false);
  expect(current.totals).toEqual({
    cost: 56550,
    revenue: 100500,
    profit: 43950,
  });
  const summary = report(source, selection({}, today)).summary!;
  expect(summary.totals).toEqual(current.totals);
  expect(summary.top.map((u) => u.profit)).toEqual(rows.map((u) => u.profit));
  expect(summary.points.reduce((n, p) => n + p.revenue - p.expenses, 0)).toBe(
    43950,
  );
  expect(timeline({ start: january.start, end: today }, [], [])).toHaveLength(
    8,
  );
  expect(
    timeline({ start: january.start, end: "2027-12-31" }, [], []),
  ).toHaveLength(12);
  source.lost_demands = [];
  expect(period(source, february, today).totals).toEqual(current.totals);
  source.assignments = [];
  expect(period(source, february, today).totals.profit).toBe(-56550);
});
it("counts inquiry dates, separates inventory shortages and uses exact rates only", () => {
  const source = demoSource(today);
  const [a, b, c, missing] = source.lost_demands;
  const rows = demandRows(
    [a, b, c, c, c, missing, { ...a, voided_at: today }],
    source.models,
  );
  expect(demandStats(rows)).toMatchObject({
    top: source.models[0].name,
    estimate: 330000,
    count: 6,
    known: 5,
  });
  expect(demandStats(rows).ranking[0]).toMatchObject({
    count: 3,
    inventory: 0,
  });
  expect(demandStats(rows).ranking[1]).toMatchObject({ quantity: 3, days: 3 });
  expect(demandStats(rows.slice(2, 5)).top).toBe("—");
  expect(suggestedAmount(source.rates, source.models[0].id, 3, 2)).toBe(2400);
  expect(suggestedAmount(source.rates, source.models[0].id, 2, 1)).toBeNull();
  expect(
    report(source, selection({ tab: "demand", range: "today" }, today)).demands,
  ).toHaveLength(1);
});
it("validates monetary precision, references, dates and manual models", () => {
  const source = demoSource(today);
  const expense = source.expenses[0],
    missing = source.lost_demands[3];
  const change = {
    id: expense.id,
    mode: "create",
    table: "expenses",
    values: expense,
  };
  expect(mutation.safeParse(change).success).toBe(true);
  for (const v of [
    { amount: 0 },
    { amount: 2.001 },
    { amount: -1 },
    { category_id: "" },
    { expense_type: "camera" },
    { camera_unit_id: source.units[0].id },
    { expense_date: "2027-02-31" },
  ]) {
    expect(
      mutation.safeParse({ ...change, values: { ...expense, ...v } }).success,
    ).toBe(false);
  }
  const lost = { ...change, table: "lost_demands", values: missing };
  expect(mutation.safeParse(lost).success).toBe(true);
  for (const v of [
    { requested_model_name: "" },
    { requested_quantity: 0 },
    { estimated_amount: -1 },
    { rental_end_date: january.start },
  ]) {
    expect(
      mutation.safeParse({ ...lost, values: { ...missing, ...v } }).success,
    ).toBe(false);
  }
});
