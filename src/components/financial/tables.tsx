import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { thaiDate } from "@/lib/dates";
import { type Camera, type Report, expenseTotal } from "@/lib/financial/report";
import { baht, satang } from "@/lib/financial/revenue";
import { demandStats, inventoryReason } from "@/lib/financial/lost-demand";
import { reasons, type Expense, type Demand } from "@/lib/financial/validation";
import { Modal, Empty } from "../ui";
import { Categories, ExpenseForm, unitOptions } from "./expense-form";
import { DemandForm } from "./demand-form";
import { VoidEditor } from "./editor";

type Props = { data: Report; demo: boolean; onSaved: () => void };
const date = (day: string) => thaiDate(day, true);
function Rows({
  headers,
  rows,
  empty,
  sort,
}: {
  headers: string[];
  rows: { id: string; cells: ReactNode[]; open?: () => void }[];
  empty: string;
  sort?: (i: number) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(rows.length / 15);
  const current = Math.min(page, pages - 1);
  if (!rows.length)
    return <Empty title={empty} description="ลองเปลี่ยนช่วงวันหรือตัวกรอง" />;
  return (
    <>
      <table className="fin-table">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h}>{sort?.(i) ?? h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(current * 15, current * 15 + 15).map((row) => (
            <tr
              key={row.id}
              onClick={row.open}
              className={row.open ? "fin-click" : ""}
            >
              {row.cells.map((v, i) => (
                <td key={headers[i]} data-label={headers[i]}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="fin-between fin-panel">
          <button
            className="button secondary"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            ก่อนหน้า
          </button>
          หน้า {current + 1} จาก {pages}
          <button
            className="button secondary"
            disabled={current === pages - 1}
            onClick={() => setPage(current + 1)}
          >
            ถัดไป
          </button>
        </div>
      )}
    </>
  );
}
function Actions({ edit, cancel }: { edit: () => void; cancel: () => void }) {
  return (
    <div className="button-row">
      <button
        className="icon-button"
        aria-label="แก้ไข"
        title="แก้ไข"
        onClick={edit}
      >
        <Pencil size={16} />
      </button>
      <button
        className="icon-button"
        aria-label="ยกเลิกรายการ"
        title="ยกเลิกรายการ"
        onClick={cancel}
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

export function Expenses({ data, demo, onSaved }: Props) {
  const [term, setTerm] = useState(""),
    [category, setCategory] = useState(""),
    [unit, setUnit] = useState("");
  const [modal, setModal] = useState<
    "categories" | { row: Expense; void: boolean }
  >();
  const categories = new Map(data.categories.map((c) => [c.id, c.name]));
  const units = new Map(unitOptions(data.catalog).map((u) => [u.id, u.label]));
  const camera = (e: Expense) =>
    e.camera_unit_id ? units.get(e.camera_unit_id) : "ส่วนกลาง";
  const filtered = data.expenses.filter(
    (e) =>
      (!category || e.category_id === category) &&
      (!unit || (e.camera_unit_id ?? "general") === unit) &&
      [e.title, categories.get(e.category_id), e.notes, camera(e)]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  const editor = {
    demo,
    onClose: () => setModal(undefined),
    onSaved: () => {
      setModal(undefined);
      onSaved();
    },
  };
  return (
    <>
      <div className="fin-filters">
        <input
          type="search"
          placeholder="ค้นหารายจ่าย"
          aria-label="ค้นหารายจ่าย"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <select
          aria-label="กรองหมวดหมู่"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">ทุกหมวดหมู่</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="กรองกล้อง"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          <option value="">ทุกกล้องและส่วนกลาง</option>
          <option value="general">เฉพาะส่วนกลาง</option>
          {[...units].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          className="button secondary"
          onClick={() => setModal("categories")}
        >
          จัดการหมวดหมู่
        </button>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h2>รายจ่าย {filtered.length} รายการ</h2>
          <h2>{baht(expenseTotal(filtered))}</h2>
        </div>
        <Rows
          key={term + category + unit}
          headers={[
            "วันที่",
            "รายการ",
            "หมวดหมู่",
            "กล้องที่เกี่ยวข้อง",
            "จำนวนเงิน",
            "จัดการ",
          ]}
          empty="ยังไม่มีรายจ่ายในช่วงนี้ กดบันทึกรายจ่ายเพื่อเพิ่มรายการ"
          rows={filtered.map((row) => ({
            id: row.id,
            cells: [
              date(row.expense_date),
              <b key="title">{row.title}</b>,
              categories.get(row.category_id),
              camera(row),
              baht(satang(row.amount)),
              <Actions
                key="actions"
                edit={() => setModal({ row, void: false })}
                cancel={() => setModal({ row, void: true })}
              />,
            ],
          }))}
        />
      </section>
      {modal === "categories" ? (
        <Categories {...editor} categories={data.categories} />
      ) : (
        modal &&
        (modal.void ? (
          <VoidEditor
            {...editor}
            table="expenses"
            id={modal.row.id}
            label={modal.row.title}
          />
        ) : (
          <ExpenseForm
            {...editor}
            categories={data.categories}
            catalog={data.catalog}
            row={modal.row}
          />
        ))
      )}
    </>
  );
}

const columns = {
  count: "จำนวนครั้งที่เช่า",
  days: "จำนวนวันเช่า",
  revenue: "รายได้",
  cost: "รายจ่ายเฉพาะกล้อง",
  profit: "กำไร",
  margin: "อัตรากำไร",
};
type Sort = keyof typeof columns;
const keys = Object.keys(columns) as Sort[];
const profitLabel = (n: number) => (
  <b className={n < 0 ? "negative" : ""}>{baht(n)}</b>
);
export function Profitability({ data, demo }: Omit<Props, "onSaved">) {
  const [model, setModel] = useState(""),
    [unit, setUnit] = useState(""),
    [detail, setDetail] = useState("");
  const [sort, setSort] = useState<Sort>("profit"),
    [desc, setDesc] = useState(true);
  const candidates = data.cameras.filter((u) => !model || u.model_id === model);
  const filtered = candidates
    .filter((u) => !unit || u.id === unit)
    .sort((a, b) => {
      const x = a[sort],
        y = b[sort];
      if (x === null || y === null)
        return Number(x === null) - Number(y === null);
      return (x - y) * (desc ? -1 : 1);
    });
  const row = data.cameras.find((u) => u.id === detail);
  const labels = ["กล้อง", ...Object.values(columns)];
  function change(k: Sort) {
    setSort(k);
    setDesc(k === sort ? !desc : true);
  }
  return (
    <>
      <div className="fin-filters">
        <select
          aria-label="กรองรุ่นกล้อง"
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setUnit("");
          }}
        >
          <option value="">ทุกรุ่น</option>
          {data.catalog.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label="กรองกล้องรายตัว"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          <option value="">กล้องทุกตัว</option>
          {candidates.map((u) => (
            <option key={u.id} value={u.id}>
              {u.code} · {u.color}
            </option>
          ))}
        </select>
        <select
          className="fin-mobile-sort"
          aria-label="เรียงตาม"
          value={sort + ":" + desc}
          onChange={(e) => {
            const [k, d] = e.target.value.split(":");
            setSort(k as Sort);
            setDesc(d === "true");
          }}
        >
          {keys.flatMap((k) =>
            [true, false].map((d) => (
              <option key={k + ":" + d} value={k + ":" + d}>
                {columns[k]} {d ? "มากไปน้อย" : "น้อยไปมาก"}
              </option>
            )),
          )}
        </select>
      </div>
      <p className="subtle">
        กำไรรายตัวคำนวณจากค่าเช่า หักค่าใช้จ่ายเฉพาะกล้อง
        ยังไม่รวมค่าใช้จ่ายส่วนกลางของร้าน
      </p>
      <section className="panel">
        <Rows
          key={model + unit + sort + desc}
          headers={labels}
          empty="ยังไม่มีกล้องที่ตรงกับตัวกรอง"
          sort={(i) =>
            i > 0 ? (
              <button onClick={() => change(keys[i - 1])}>
                {labels[i]}
                {keys[i - 1] === sort &&
                  (desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />)}
              </button>
            ) : null
          }
          rows={filtered.map((u) => ({
            id: u.id,
            open: () => setDetail(u.id),
            cells: [
              <button key="camera" className="fin-camera">
                {u.model} · {u.code}
                {!u.active && " (ปิดใช้งาน)"}
              </button>,
              u.count,
              u.days,
              baht(u.revenue),
              baht(u.cost),
              profitLabel(u.profit),
              u.margin === null ? "—" : u.margin.toFixed(1) + "%",
            ],
          }))}
        />
      </section>
      {row && (
        <CameraDetails row={row} demo={demo} close={() => setDetail("")} />
      )}
    </>
  );
}

function CameraDetails({
  row: u,
  demo,
  close,
}: {
  row: Camera;
  demo: boolean;
  close: () => void;
}) {
  return (
    <Modal title={u.model + " · " + u.code} onClose={close}>
      <div className="form-body fin-stack">
        <div>
          <div className="fin-line">
            รายได้<b>{baht(u.revenue)}</b>
          </div>
          <div className="fin-line">
            รายจ่ายเฉพาะกล้อง<b>{baht(u.cost)}</b>
          </div>
          <div className="fin-line">กำไรเฉพาะกล้อง{profitLabel(u.profit)}</div>
          <div className="fin-line">
            จำนวนการเช่า
            <b>
              {u.count} ครั้ง · {u.days} วัน
            </b>
          </div>
          <div className="fin-line">
            รายได้เฉลี่ยต่อวันเช่า
            <b>{u.average === null ? "—" : baht(u.average)}</b>
          </div>
        </div>
        <section>
          <h3>ประวัติการเช่า</h3>
          {!u.count && <p className="subtle">ยังไม่มีการเช่าในช่วงนี้</p>}
          {u.rentals.map((r) => (
            <div className="fin-line" key={r.id}>
              <span>
                <Link
                  className="text-button"
                  prefetch={false}
                  href={
                    (demo ? "/demo" : "/") +
                    "?date=" +
                    r.bookingStart +
                    "&booking=" +
                    r.id
                  }
                >
                  เปิดคิว {r.reference}
                </Link>
                <small>
                  {date(r.start)}
                  {r.end !== r.start && " – " + date(r.end)}
                </small>
              </span>
              <b>{baht(r.revenue)}</b>
            </div>
          ))}
        </section>
        <section>
          <h3>ประวัติรายจ่าย</h3>
          {!u.expenses.length && (
            <p className="subtle">ยังไม่มีรายจ่ายในช่วงนี้</p>
          )}
          {u.expenses.map((e) => (
            <div key={e.id} className="fin-line">
              <span>
                {date(e.expense_date)} · {e.title}
              </span>
              <b>{baht(satang(e.amount))}</b>
            </div>
          ))}
        </section>
      </div>
    </Modal>
  );
}

export function LostDemand({ data, demo, onSaved }: Props) {
  const [model, setModel] = useState(""),
    [reason, setReason] = useState("");
  const [modal, setModal] = useState<{
    row: Demand & { model: string };
    void: boolean;
  }>();
  const records = data.demands.filter(
    (d) => (!model || d.model === model) && (!reason || d.reason === reason),
  );
  const stats = demandStats(records);
  const editor = {
    demo,
    onClose: () => setModal(undefined),
    onSaved: () => {
      setModal(undefined);
      onSaved();
    },
  };
  return (
    <>
      <div className="fin-filters">
        <select
          aria-label="กรองรุ่นที่ต้องการ"
          value={model}
          onChange={(e) => setModel(e.target.value)}
        >
          <option value="">ทุกรุ่น</option>
          {[...new Set([...data.demands.map((d) => d.model), model])]
            .filter(Boolean)
            .map((name) => (
              <option key={name}>{name}</option>
            ))}
        </select>
        <select
          aria-label="กรองสาเหตุ"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        >
          <option value="">ทุกสาเหตุ</option>
          {Object.entries(reasons).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <div className="panel fin-grid fin-panel fin-missed">
        <div>
          จำนวนโอกาสที่พลาดไป<strong>{stats.count} ครั้ง</strong>
        </div>
        <div>
          มูลค่ารายได้ที่พลาดไปโดยประมาณ
          <strong>{stats.known ? baht(stats.estimate) : "—"}</strong>
        </div>
        <div>
          รุ่นที่มีความต้องการสูงสุด<strong>{stats.top}</strong>
        </div>
      </div>
      <p className="subtle">
        นับตามวันที่ลูกค้าติดต่อ · มูลค่าประมาณจาก {stats.known}{" "}
        รายการที่ทราบราคา ไม่รวมในรายได้จริง ·
        รุ่นที่ต้องการสูงสุดนับเฉพาะกรณีกล้องไม่ว่าง ไม่พอ อยู่ระหว่างซ่อม
        หรือไม่มีรุ่น
      </p>
      <section className="panel">
        <div className="panel-heading">
          <h2>อันดับตามจำนวนครั้งที่พลาด</h2>
        </div>
        <Rows
          key={model + reason}
          headers={[
            "รุ่นกล้อง",
            "จำนวนครั้งที่พลาด",
            "ครั้งที่กล้องไม่พอหรือไม่มีรุ่น",
            "จำนวนกล้องที่ต้องการ",
            "วันเช่ารวมทุกตัว",
            "มูลค่าโดยประมาณ",
          ]}
          empty="ยังไม่มีโอกาสที่พลาดไป"
          rows={stats.ranking.map((r) => ({
            id: r.model,
            cells: [
              r.model,
              r.count,
              r.inventory,
              r.quantity,
              r.days,
              r.known ? baht(r.estimate) : "—",
            ],
          }))}
        />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <h2>รายละเอียดการติดต่อ</h2>
        </div>
        <Rows
          key={model + reason}
          headers={[
            "วันที่ติดต่อ",
            "รุ่นกล้อง",
            "ช่วงเช่า",
            "สาเหตุ",
            "มูลค่าโดยประมาณ",
            "จัดการ",
          ]}
          empty="ยังไม่มีรายการติดต่อ"
          rows={records.map((row) => ({
            id: row.id,
            cells: [
              date(row.inquiry_date),
              <span key="model">
                {row.model} · {row.requested_quantity} ตัว
                {row.notes && <small>{row.notes}</small>}
              </span>,
              date(row.rental_start_date) + " – " + date(row.rental_end_date),
              <span key="reason">
                {reasons[row.reason]}
                <small>
                  {inventoryReason(row.reason)
                    ? "ข้อจำกัดด้านกล้อง"
                    : "สาเหตุอื่น"}
                </small>
              </span>,
              row.estimated_amount === null
                ? "—"
                : baht(satang(row.estimated_amount)),
              <Actions
                key="actions"
                edit={() => setModal({ row, void: false })}
                cancel={() => setModal({ row, void: true })}
              />,
            ],
          }))}
        />
      </section>
      {modal &&
        (modal.void ? (
          <VoidEditor
            {...editor}
            table="lost_demands"
            id={modal.row.id}
            label={modal.row.model}
          />
        ) : (
          <DemandForm {...editor} catalog={data.catalog} row={modal.row} />
        ))}
    </>
  );
}
