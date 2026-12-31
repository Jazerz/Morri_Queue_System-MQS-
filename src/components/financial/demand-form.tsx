"use client";
import { useState } from "react";
import { rentalDays, todayBangkok } from "@/lib/dates";
import { suggestedAmount } from "@/lib/financial/lost-demand";
import { reasons, type Demand } from "@/lib/financial/validation";
import type { Inventory } from "@/lib/financial/report";
import { Editor, Notes, field, type EditorProps } from "./editor";

export type RequestSeed = {
  model: string;
  start: string;
  end: string;
  quantity: number;
};
export function DemandForm({
  catalog,
  row,
  seed,
  ...props
}: EditorProps & { catalog: Inventory; row?: Demand; seed?: RequestSeed }) {
  const today = todayBangkok();
  const [model, setModel] = useState(
    row?.camera_model_id ?? (row ? "manual" : (seed?.model ?? "")),
  );
  const [start, setStart] = useState(
    row?.rental_start_date ?? seed?.start ?? today,
  );
  const [end, setEnd] = useState(row?.rental_end_date ?? seed?.end ?? today);
  const [quantity, setQuantity] = useState(
    String(row?.requested_quantity ?? seed?.quantity ?? 1),
  );
  const [override, setOverride] = useState<string | null>(
    row ? String(row.estimated_amount ?? "") : null,
  );
  const days = rentalDays(start, end);
  const suggestion = suggestedAmount(
    catalog.rates,
    model,
    days,
    Number(quantity),
  );
  return (
    <Editor
      {...props}
      title={row ? "แก้ไขโอกาสที่พลาดไป" : "บันทึกโอกาสที่พลาดไป"}
      build={(form, id) => ({
        id: row?.id ?? id,
        mode: row ? "edit" : "create",
        table: "lost_demands",
        values: {
          inquiry_date: field(form, "inquiry"),
          camera_model_id: model === "manual" ? null : model,
          requested_model_name:
            model === "manual" ? field(form, "manual") : null,
          rental_start_date: start,
          rental_end_date: end,
          requested_quantity: Number(quantity),
          estimated_amount:
            field(form, "estimate") === ""
              ? null
              : Number(field(form, "estimate")),
          reason: field(form, "reason") as Demand["reason"],
          notes: field(form, "notes"),
        },
      })}
    >
      <label>
        วันที่ลูกค้าติดต่อ
        <input
          required
          type="date"
          name="inquiry"
          defaultValue={row?.inquiry_date ?? today}
        />
      </label>
      <label>
        รุ่นกล้องที่ต้องการ
        <select
          required
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setOverride(null);
          }}
        >
          <option value="">เลือกรุ่นกล้อง</option>
          {catalog.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value="manual">ระบุรุ่นอื่น</option>
        </select>
      </label>
      {model === "manual" && (
        <label>
          ชื่อรุ่นอื่น
          <input
            name="manual"
            required
            maxLength={120}
            defaultValue={row?.requested_model_name ?? ""}
          />
        </label>
      )}
      <div className="form-grid">
        <label>
          วันที่เริ่มเช่า
          <input
            type="date"
            required
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              if (e.target.value > end) setEnd(e.target.value);
              setOverride(null);
            }}
          />
        </label>
        <label>
          วันที่สิ้นสุดการเช่า
          <input
            type="date"
            required
            min={start}
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              setOverride(null);
            }}
          />
        </label>
      </div>
      <div className="fin-pair">
        <label>
          จำนวนกล้องที่ต้องการ
          <input
            required
            type="number"
            inputMode="numeric"
            min="1"
            max="2147483647"
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              setOverride(null);
            }}
          />
        </label>
        <label>
          มูลค่าค่าเช่าโดยประมาณ (บาท)
          <input
            type="number"
            inputMode="decimal"
            min="0"
            max="9999999999.99"
            step="0.01"
            name="estimate"
            placeholder="ยังไม่ทราบ"
            value={override ?? suggestion ?? ""}
            onChange={(e) => setOverride(e.target.value)}
          />
        </label>
      </div>
      <p className="subtle">
        เช่า {days} วัน ·{" "}
        {suggestion === null
          ? "ระบุยอดรวมเองหรือเว้นว่างหากยังไม่ทราบ"
          : override === null
            ? "แนะนำตามราคาเช่ารวมทุกตัว แก้ไขได้"
            : "ใช้ยอดที่ระบุเอง"}
      </p>
      <label>
        สาเหตุ
        <select
          name="reason"
          defaultValue={
            row?.reason ?? (seed && seed.quantity > 1 ? "shortage" : "busy")
          }
        >
          {Object.entries(reasons).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Notes value={row?.notes} />
    </Editor>
  );
}
