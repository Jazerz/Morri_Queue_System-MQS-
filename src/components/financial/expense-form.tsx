"use client";
import { useId, useState } from "react";
import { todayBangkok } from "@/lib/dates";
import type { Category, Expense } from "@/lib/financial/validation";
import type { Inventory } from "@/lib/financial/report";
import { Editor, Notes, field, type EditorProps } from "./editor";

export function unitOptions(catalog: Inventory) {
  const models = new Map(catalog.models.map((m) => [m.id, m.name]));
  return catalog.units.map((u) => ({
    id: u.id,
    label:
      [models.get(u.model_id), u.code, u.color].filter(Boolean).join(" · ") +
      (u.active ? "" : " (ปิดใช้งาน)"),
  }));
}
export function ExpenseForm({
  catalog,
  categories,
  row,
  ...props
}: EditorProps & {
  catalog: Inventory;
  categories: Category[];
  row?: Expense;
}) {
  const [specific, setSpecific] = useState(row?.expense_type === "camera");
  const list = useId();
  const options = unitOptions(catalog);
  const enabled = categories.filter(
    (c) => c.active || row?.category_id === c.id,
  );
  return (
    <Editor
      {...props}
      title={row ? "แก้ไขรายจ่าย" : "บันทึกรายจ่าย"}
      build={(form, id) => ({
        id: row?.id ?? id,
        mode: row ? "edit" : "create",
        table: "expenses",
        values: {
          expense_date: field(form, "date"),
          title: field(form, "title"),
          category_id: field(form, "category"),
          amount: Number(field(form, "amount")),
          expense_type: specific ? "camera" : "general",
          camera_unit_id: specific
            ? (options.find((o) => o.label === field(form, "camera"))?.id ??
              null)
            : null,
          notes: field(form, "notes"),
        },
      })}
    >
      <div className="form-grid">
        <label>
          วันที่
          <input
            required
            type="date"
            name="date"
            defaultValue={row?.expense_date ?? todayBangkok()}
          />
        </label>
        <label>
          หมวดหมู่
          <select
            required
            name="category"
            defaultValue={row?.category_id ?? ""}
          >
            <option value="">เลือกหมวดหมู่</option>
            {enabled.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!enabled.length && <p>กรุณาเพิ่มหมวดหมู่ในแท็บรายจ่ายก่อน</p>}
      <label>
        รายการ
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={row?.title}
          placeholder="เช่น เปลี่ยนสายคล้องกล้อง"
        />
      </label>
      <div className="form-grid">
        <label>
          จำนวนเงิน (บาท)
          <input
            name="amount"
            required
            type="number"
            min="0.01"
            max="9999999999.99"
            step="0.01"
            inputMode="decimal"
            defaultValue={row?.amount}
            placeholder="0.00"
          />
        </label>
        <label>
          ประเภทรายจ่าย
          <select
            value={specific ? "camera" : "general"}
            onChange={(e) => setSpecific(e.target.value === "camera")}
          >
            <option value="general">ค่าใช้จ่ายส่วนกลาง</option>
            <option value="camera">ค่าใช้จ่ายเฉพาะกล้อง</option>
          </select>
        </label>
      </div>
      {specific && (
        <label>
          กล้องที่เกี่ยวข้อง
          <input
            required
            list={list}
            name="camera"
            placeholder="ค้นหารุ่น รหัส หรือสี แล้วเลือกจากรายการ"
            defaultValue={
              options.find((o) => o.id === row?.camera_unit_id)?.label
            }
            onChange={(e) =>
              e.target.setCustomValidity(
                options.some((o) => o.label === e.target.value)
                  ? ""
                  : "กรุณาเลือกกล้องจากรายการ",
              )
            }
          />
          <datalist id={list}>
            {options.map((o) => (
              <option key={o.id} value={o.label} />
            ))}
          </datalist>
        </label>
      )}
      <Notes value={row?.notes} />
    </Editor>
  );
}

export function Categories({
  categories,
  ...props
}: EditorProps & { categories: Category[] }) {
  const [row, setRow] = useState<Category>();
  return (
    <Editor
      key={row?.id ?? "new"}
      {...props}
      title="จัดการหมวดหมู่"
      build={(form, id) => ({
        id: row?.id ?? id,
        mode: row ? "edit" : "create",
        table: "expense_categories",
        values: { name: field(form, "name"), active: form.has("active") },
      })}
    >
      <label>
        เลือกหมวดหมู่
        <select
          value={row?.id ?? ""}
          onChange={(e) =>
            setRow(categories.find((c) => c.id === e.target.value))
          }
        >
          <option value="">เพิ่มหมวดหมู่ใหม่</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {!c.active && " (ปิดใช้งาน)"}
            </option>
          ))}
        </select>
      </label>
      <label>
        ชื่อหมวดหมู่
        <input
          name="name"
          required
          maxLength={120}
          defaultValue={row?.name}
          onChange={(e) =>
            e.target.setCustomValidity(
              categories.some(
                (c) => c.id !== row?.id && c.name === e.target.value.trim(),
              )
                ? "ชื่อหมวดหมู่ซ้ำ"
                : "",
            )
          }
        />
      </label>
      <label className="check-label">
        <input
          name="active"
          type="checkbox"
          defaultChecked={row?.active ?? true}
        />
        เปิดใช้งาน
      </label>
      <p className="subtle">
        เมื่อปิดใช้งาน รายจ่ายที่บันทึกไว้ยังคงอยู่ในรายงาน
      </p>
    </Editor>
  );
}
