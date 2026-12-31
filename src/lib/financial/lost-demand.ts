import { rentalDays } from "../dates";
import type { Model, Rate } from "../types";
import { satang } from "./revenue";
import type { Demand } from "./validation";

export function suggestedAmount(
  rates: Rate[],
  model: string,
  days: number,
  quantity: number,
) {
  const rate = rates.find((r) => r.model_id === model && r.days === days);
  if (!rate || !Number.isInteger(quantity) || quantity < 1) return null;
  const total = satang(rate.price) * quantity;
  return total <= 999999999999 ? total / 100 : null;
}
export const inventoryReason = (reason: Demand["reason"]) =>
  ["busy", "shortage", "repair", "missing"].includes(reason);
export function demandRows(records: Demand[], models: Model[]) {
  const names = new Map(models.map((m) => [m.id, m.name]));
  return records
    .filter((d) => !d.voided_at)
    .map((d) => ({
      ...d,
      model:
        d.requested_model_name ||
        names.get(d.camera_model_id ?? "") ||
        "ไม่ทราบรุ่น",
    }));
}
export function demandStats(records: ReturnType<typeof demandRows>) {
  const groups = new Map<
    string,
    {
      model: string;
      count: number;
      inventory: number;
      quantity: number;
      days: number;
      estimate: number;
      known: number;
    }
  >();
  let estimate = 0,
    known = 0,
    count = 0;
  for (const d of records) {
    if (d.voided_at) continue;
    const key = d.model.trim().toLowerCase();
    const row = groups.get(key) ?? {
      model: d.model,
      count: 0,
      inventory: 0,
      quantity: 0,
      days: 0,
      estimate: 0,
      known: 0,
    };
    count++;
    row.count++;
    if (inventoryReason(d.reason)) row.inventory++;
    row.quantity += d.requested_quantity;
    row.days +=
      rentalDays(d.rental_start_date, d.rental_end_date) * d.requested_quantity;
    if (d.estimated_amount !== null) {
      const amount = satang(d.estimated_amount);
      estimate += amount;
      known++;
      row.estimate += amount;
      row.known++;
    }
    groups.set(key, row);
  }
  const ranking = [...groups.values()].sort(
    (a, b) => b.count - a.count || a.model.localeCompare(b.model, "th"),
  );
  const top =
    ranking
      .filter((r) => r.inventory)
      .sort((a, b) => b.inventory - a.inventory)[0]?.model ?? "—";
  return { count, estimate, known, top, ranking };
}
