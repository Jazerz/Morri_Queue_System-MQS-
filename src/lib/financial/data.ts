import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pages } from "../data";
import type { Model, Rate, Unit } from "../types";
import type { Selection } from "./date-range";
import { report } from "./report";
import type { Assignment } from "./revenue";
import type { Category, Demand, Expense } from "./validation";

export async function loadReport(
  db: SupabaseClient,
  s: Selection,
  advanced = true,
) {
  const overview = s.tab === "overview";
  const { start, end } = s.current;
  const from = overview ? s.previous.start : start;
  // Page at the assignment level. No customer data or delivery details cross this boundary.
  const [
    models,
    units,
    rates,
    expense_categories,
    assignments,
    expenses,
    lost_demands,
  ] = await Promise.all([
    pages<Model>((a, b) =>
      db
        .from("camera_models")
        .select("id,name,active")
        .order("name")
        .order("id")
        .range(a, b),
    ),
    pages<Unit>((a, b) =>
      db
        .from("camera_units")
        .select("id,model_id,code,number,color,active")
        .order("code")
        .range(a, b),
    ),
    s.tab === "demand"
      ? pages<Rate>((a, b) =>
          db
            .from("rental_rates")
            .select("id,model_id,days,price")
            .order("id")
            .range(a, b),
        )
      : [],
    pages<Category>((a, b) =>
      db
        .from("expense_categories")
        .select("id,name,active")
        .order("name")
        .range(a, b),
    ),
    overview || s.tab === "cameras"
      ? pages<Assignment>((a, b) =>
          db
            .from("booking_cameras")
            .select(
              "unit_id,price,cancelled,bookings!inner(id,reference,start_date,end_date,status)",
            )
            .eq("cancelled", false)
            .in("bookings.status", ["dispatched", "returned"])
            .lte("bookings.start_date", end < s.today ? end : s.today)
            .gte("bookings.end_date", from)
            .order("id")
            .range(a, b),
        )
      : [],
    s.tab === "demand"
      ? []
      : pages<Expense>((a, b) =>
          db
            .from("expenses")
            .select(
              "id,title,category_id,expense_date,expense_type,camera_unit_id,amount,notes",
            )
            .is("voided_at", null)
            .gte("expense_date", from)
            .lte("expense_date", end)
            .order("expense_date", { ascending: false })
            .order("id")
            .range(a, b),
        ),
    advanced && (overview || s.tab === "demand")
      ? pages<Demand>((a, b) =>
          db
            .from("lost_demands")
            .select(
              "id,inquiry_date,camera_model_id,requested_model_name,rental_start_date,rental_end_date,requested_quantity,estimated_amount,reason,notes",
            )
            .is("voided_at", null)
            .gte("inquiry_date", start)
            .lte("inquiry_date", end)
            .order("inquiry_date", { ascending: false })
            .order("id")
            .range(a, b),
        )
      : [],
  ]);
  const result = report(
    {
      models,
      units,
      rates,
      expense_categories,
      assignments,
      expenses,
      lost_demands,
    },
    s,
  );
  if (!advanced && result.summary) result.summary.top = [];
  return result;
}
