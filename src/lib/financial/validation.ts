import { z } from "zod";
import { validDate } from "../dates";

export const reasons = {
  busy: "กล้องไม่ว่าง",
  shortage: "กล้องมีจำนวนไม่เพียงพอ",
  repair: "กล้องอยู่ระหว่างซ่อม",
  delivery: "ระยะเวลาจัดส่งไม่ทัน",
  price: "ลูกค้าไม่รับราคาที่เสนอ",
  missing: "ไม่มีรุ่นที่ลูกค้าต้องการ",
  other: "อื่น ๆ",
};
const date = z
  .string()
  .refine((v) => validDate(v) && v >= "0001-01-01", "วันที่ไม่ถูกต้อง");
const amount = z
  .number()
  .nonnegative()
  .max(9999999999.99)
  .refine(
    (n) => /^\d+(\.\d{1,2})?$/.test(String(n)),
    "ระบุทศนิยมได้ไม่เกินสองตำแหน่ง",
  );
const notes = z.string().trim().max(2000);
const category = z.object({
  name: z.string().trim().min(1).max(120),
  active: z.boolean(),
});
const expense = z
  .object({
    expense_date: date,
    category_id: z.uuid(),
    title: z.string().trim().min(1).max(200),
    amount: amount.positive(),
    expense_type: z.enum(["general", "camera"]),
    camera_unit_id: z.uuid().nullable(),
    notes,
  })
  .refine(
    (v) => (v.expense_type === "camera") === !!v.camera_unit_id,
    "กรุณาตรวจสอบกล้องที่เกี่ยวข้อง",
  );
const demand = z
  .object({
    inquiry_date: date,
    camera_model_id: z.uuid().nullable(),
    requested_model_name: z.string().trim().min(1).max(120).nullable(),
    rental_start_date: date,
    rental_end_date: date,
    requested_quantity: z.number().int().positive().max(2147483647),
    estimated_amount: amount.nullable(),
    reason: z.enum(Object.keys(reasons) as (keyof typeof reasons)[]),
    notes,
  })
  .refine(
    (v) =>
      !!v.camera_model_id !== !!v.requested_model_name &&
      v.rental_start_date <= v.rental_end_date,
    "กรุณาตรวจสอบรุ่นและช่วงวันเช่า",
  );
const write = { id: z.uuid(), mode: z.enum(["create", "edit"]) };
export const mutation = z.union([
  z.object({
    ...write,
    table: z.literal("expense_categories"),
    values: category,
  }),
  z.object({ ...write, table: z.literal("expenses"), values: expense }),
  z.object({ ...write, table: z.literal("lost_demands"), values: demand }),
  z.object({
    id: z.uuid(),
    mode: z.literal("void"),
    table: z.enum(["expenses", "lost_demands"]),
  }),
]);
export type Mutation = z.infer<typeof mutation>;
type RecordFields = { id: string; voided_at?: string | null };
export type Expense = z.infer<typeof expense> & RecordFields;
export type Demand = z.infer<typeof demand> & RecordFields;
export type Category = z.infer<typeof category> & { id: string };
