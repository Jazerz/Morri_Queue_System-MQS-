"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Copy, History, Package, RefreshCw, Plus } from "lucide-react";
import {
  barcodeSchema,
  directions,
  deliveredMessage,
  isEMS,
  isException,
  normalizeTracking,
  statusLabels,
  thaiStamp,
  type Direction,
  type Shipment,
  type TrackingBooking,
  type PostalEvent,
  type ParcelInput,
} from "@/lib/tracking";
import { Modal, Notice } from "./ui";
import { DeliveryOverview } from "./delivery-overview";

type Result = {
  message?: string;
  error?: string;
  shipments?: Shipment[];
  events?: PostalEvent[];
  configured?: boolean;
};
async function request(body: unknown, signal?: AbortSignal): Promise<Result> {
  try {
    const res = await fetch("/api/tracking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok && !data.error) throw Error();
    return data;
  } catch {
    return { error: "โหลดข้อมูลพัสดุไม่ได้ กรุณาลองใหม่" };
  }
}
type TrackingTarget = Shipment | Pick<Shipment, "booking_id" | "direction">;
type TrackingState = {
  shipments: Shipment[];
  loading: boolean;
  error: string;
  configured: boolean;
  busy: boolean;
  feedback: Result;
  reload: () => void;
  details: (target: TrackingTarget) => void;
  manage: (b: TrackingBooking) => void;
  copy: (s: Shipment) => void;
  save: (b: TrackingBooking, p: ParcelInput) => Promise<boolean>;
  sync: (id: string | null) => void;
  demo?: Shipment[];
};
const Context = createContext<TrackingState | null>(null);
export function useTracking() {
  return useContext(Context)!;
}
export function TrackingProvider({
  bookings,
  children,
  demo,
  refreshKey,
  returnAddress,
}: {
  bookings: TrackingBooking[];
  children: ReactNode;
  demo?: Shipment[];
  refreshKey?: number;
  returnAddress?: string;
}) {
  const ids = [
    ...new Set(bookings.filter((b) => isEMS(b.delivery_name)).map((b) => b.id)),
  ]
    .sort()
    .join(",");
  const [shipments, setShipments] = useState<Shipment[]>(demo ?? []);
  const [configured, setConfigured] = useState(true),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(!demo);
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState<Result>({});
  const [open, setOpen] = useState<TrackingTarget>();
  const selected =
    open && "id" in open
      ? ((demo ?? shipments).find((s) => s.id === open.id) ?? open)
      : undefined;
  const booking = open && bookings.find((b) => b.id === open.booking_id);
  const [editing, setEditing] = useState<TrackingBooking>();
  const lock = useRef(false);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    if (demo) return;
    const ctrl = new AbortController();
    async function load() {
      setLoading(true);
      const all: Shipment[] = [];
      const list = ids ? ids.split(",") : [];
      for (let i = 0; i < list.length; i += 100) {
        const data = await request(
          { action: "list", ids: list.slice(i, i + 100) },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        if (!data.shipments) {
          setError(data.error ?? "โหลดข้อมูลพัสดุไม่ได้");
          setLoading(false);
          return;
        }
        all.push(...data.shipments);
        setConfigured(!!data.configured);
      }
      setShipments(all);
      setError("");
      setLoading(false);
    }
    void load();
    window.addEventListener("focus", reload);
    return () => {
      ctrl.abort();
      window.removeEventListener("focus", reload);
    };
  }, [ids, demo, revision, reload, refreshKey]);
  useEffect(() => {
    const timer = setTimeout(() => setFeedback({}), 5000);
    return () => clearTimeout(timer);
  }, [feedback.message, feedback.error]);
  async function run(body: unknown) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setFeedback({});
    const data = demo
      ? { message: "โหมดตัวอย่าง • ไม่มีการเชื่อมต่อจริง" }
      : await request(body);
    setFeedback(data);
    reload();
    lock.current = false;
    setBusy(false);
    return !data.error && !demo;
  }
  async function copy(s: Shipment) {
    try {
      await navigator.clipboard.writeText(s.tracking_number);
      setFeedback({ message: "คัดลอกเลขพัสดุแล้ว" });
    } catch {
      setFeedback({ error: "คัดลอกไม่ได้ กรุณาเลือกเลขพัสดุแล้วคัดลอก" });
    }
  }
  const value = {
    shipments: demo ?? shipments,
    loading,
    error,
    configured,
    busy,
    feedback,
    reload,
    details: setOpen,
    manage: setEditing,
    copy,
    demo,
    save: (b: TrackingBooking, p: ParcelInput) =>
      run({ action: "save", target: b.id, expected: b.version, parcel: p }),
    sync: (id: string | null) => void run({ action: "sync", id }),
  };
  return (
    <Context.Provider value={value}>
      {children}
      {editing && (
        <Modal
          wide
          title={"EMS • MQS-" + editing.reference}
          onClose={() => setEditing(undefined)}
        >
          <div className="form-body">
            <ShipmentPanel booking={editing} />
          </div>
        </Modal>
      )}
      {(feedback.message || feedback.error) && (
        <div className="ems-toast">
          <Feedback />
        </div>
      )}
      {open && booking && (
        <Modal
          title={"รายละเอียดการส่ง • " + directions[open.direction]}
          onClose={() => setOpen(undefined)}
        >
          <div className="form-body ems-stack">
            <div className="ems-line">
              {selected && (
                <>
                  <strong>{selected.tracking_number}</strong>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="คัดลอกเลขพัสดุ"
                    onClick={() => copy(selected)}
                  >
                    <Copy size={16} />
                  </button>
                </>
              )}
              <ShipmentBadge shipment={selected} />
            </div>
            <DeliveryOverview
              booking={booking}
              direction={open.direction}
              shipment={selected}
              returnAddress={returnAddress}
            />
            {selected && <Timeline shipment={selected} revision={revision} />}
          </div>
        </Modal>
      )}
    </Context.Provider>
  );
}
function Feedback() {
  const { feedback } = useTracking();
  return feedback.message || feedback.error ? (
    <Notice kind={feedback.error ? "error" : "success"}>
      {feedback.error || feedback.message}
    </Notice>
  ) : null;
}
export function TrackingNotice() {
  const t = useTracking();
  return t.error ? (
    <Notice kind="error">
      {t.error}{" "}
      <button type="button" className="text-button" onClick={t.reload}>
        ลองใหม่
      </button>
    </Notice>
  ) : !t.configured ? (
    <Notice>
      ยังไม่ได้ตั้งค่าการเชื่อมต่อไปรษณีย์ไทย บันทึกเลขและดูข้อมูลเดิมได้
    </Notice>
  ) : null;
}
export function ShipmentBadge({ shipment: s }: { shipment?: Shipment }) {
  const status = s?.tracking_status ?? "pending_tracking";
  return (
    <span className={"ems-badge ems-" + status}>{statusLabels[status]}</span>
  );
}
export function ShipmentActions({ shipment: s }: { shipment: Shipment }) {
  const t = useTracking();
  return (
    <div className="ems-actions">
      <button
        type="button"
        className="icon-button"
        title="คัดลอกเลขพัสดุ"
        aria-label="คัดลอกเลขพัสดุ"
        onClick={() => t.copy(s)}
      >
        <Copy size={15} />
      </button>
      {!s.archived_at && (
        <button
          type="button"
          className="icon-button"
          title="อัปเดตสถานะ"
          aria-label="อัปเดตสถานะ"
          disabled={t.busy}
          onClick={() => t.sync(s.id)}
        >
          <RefreshCw size={15} />
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        title="ดูประวัติพัสดุ"
        aria-label="ดูประวัติพัสดุ"
        onClick={() => t.details(s)}
      >
        <History size={16} />
      </button>
    </div>
  );
}
export function Barcode({ shipment: s }: { shipment: Shipment }) {
  const { details } = useTracking();
  return (
    <button className="ems-number" type="button" onClick={() => details(s)}>
      {s.tracking_number}
    </button>
  );
}
function Timeline({
  shipment: s,
  revision,
}: {
  shipment: Shipment;
  revision: number;
}) {
  const { demo, sync, busy, reload } = useTracking();
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    const ctrl = new AbortController();
    async function load() {
      setResult(undefined);
      const data = demo
        ? {
            events: s.latest_event_at
              ? [
                  {
                    event_time: s.latest_event_at,
                    status_code: s.tracking_status_code!,
                    status_description: s.tracking_status_description!,
                    location: s.latest_location ?? "",
                  },
                ]
              : [],
          }
        : await request({ action: "history", id: s.id }, ctrl.signal);
      if (!ctrl.signal.aborted) setResult(data);
    }
    void load();
    return () => ctrl.abort();
  }, [
    s.id,
    s.latest_event_at,
    s.latest_location,
    s.tracking_status_code,
    s.tracking_status_description,
    revision,
    demo,
  ]);
  return (
    <>
      <div className="ems-line ems-sync">
        <small>ซิงก์สำเร็จล่าสุด {thaiStamp(s.last_checked_at)}</small>
        {s.archived_at ? (
          <Notice>เลขเดิมก่อนแก้ไข</Notice>
        ) : (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => sync(s.id)}
          >
            <RefreshCw size={16} />
            {busy ? "กำลังอัปเดต…" : "อัปเดตสถานะ"}
          </button>
        )}
      </div>
      <Feedback />
      {s.sync_error && <Notice kind="error">{s.sync_error}</Notice>}
      <h3>ประวัติพัสดุ{directions[s.direction]}</h3>
      {!result ? (
        <p role="status">กำลังโหลดประวัติ…</p>
      ) : result.error ? (
        <Notice kind="error">
          {result.error}{" "}
          <button className="text-button" type="button" onClick={reload}>
            ลองใหม่
          </button>
        </Notice>
      ) : !result.events?.length ? (
        <p>ยังไม่มีประวัติการติดตาม</p>
      ) : (
        <ol className="ems-timeline">
          {result.events.map((e) => (
            <li key={JSON.stringify(e)}>
              <time dateTime={e.event_time}>{thaiStamp(e.event_time)}</time>
              <strong>
                {e.status_description} · {e.status_code}
              </strong>
              <span>{e.location || "—"}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
type EditorProps = {
  booking: TrackingBooking;
  direction: Direction;
  shipment?: Shipment;
  active: Shipment[];
};
function ParcelEditor({
  booking: b,
  direction,
  shipment: s,
  active,
}: EditorProps) {
  const t = useTracking();
  const assigned = new Set(
    active
      .filter((p) => p.id !== s?.id)
      .flatMap((p) => p.shipment_units.map((u) => u.unit_id)),
  );
  const [number, setNumber] = useState(s?.tracking_number ?? ""),
    [error, setError] = useState("");
  const [units, setUnits] = useState(() =>
    b.booking_cameras
      .filter((c) =>
        s
          ? s.shipment_units.some((u) => u.unit_id === c.unit_id)
          : !assigned.has(c.unit_id),
      )
      .map((c) => c.unit_id),
  );
  async function submit() {
    if (t.loading || t.busy || t.error || b.status === "cancelled") return;
    const parsed = barcodeSchema.safeParse(number);
    if (!parsed.success)
      return setError("กรุณากรอกเลข EMS 13 ตัว เช่น EX123456789TH");
    if (!units.length) return setError("กรุณาเลือกกล้องในพัสดุ");
    setError("");
    if (
      await t.save(b, {
        id: s?.id,
        revision: s?.revision,
        direction,
        unit_ids: units,
        tracking_number: parsed.data,
      })
    )
      setNumber(parsed.data);
  }
  return (
    <div className="ems-editor">
      <div className="ems-line">
        <input
          aria-label={"เลขพัสดุ" + directions[direction]}
          placeholder="EX123456789TH"
          maxLength={100}
          value={number}
          onChange={(e) => setNumber(normalizeTracking(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <button
          type="button"
          className="button secondary"
          disabled={
            t.busy || t.loading || !!t.error || b.status === "cancelled"
          }
          onClick={submit}
        >
          บันทึกเลข
        </button>
      </div>
      {(b.booking_cameras.length > 1 || !units.length || assigned.size > 0) && (
        <div className="ems-line">
          {b.booking_cameras.map((c) => (
            <label key={c.unit_id}>
              <input
                type="checkbox"
                checked={units.includes(c.unit_id)}
                onChange={(e) =>
                  setUnits(
                    e.target.checked
                      ? [...units, c.unit_id]
                      : units.filter((u) => u !== c.unit_id),
                  )
                }
              />
              {c.unit_code}
            </label>
          ))}
        </div>
      )}
      {units.some((id) => assigned.has(id)) && (
        <Notice>
          มีกล้องที่เลือกไว้ในพัสดุ{directions[direction]}ชิ้นอื่นแล้ว
          กรุณาตรวจสอบก่อนบันทึก
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {s && number !== s.tracking_number && (
        <small>การแก้เลขจะเก็บประวัติเดิมแยกไว้</small>
      )}
      {s && (
        <>
          <div className="ems-line">
            <ShipmentBadge shipment={s} />
            <ShipmentActions shipment={s} />
          </div>
          {s.tracking_status === "delivered" && (
            <strong>{deliveredMessage(direction)}</strong>
          )}
          <small>
            {s.latest_location || "ยังไม่มีสถานที่"} ·{" "}
            {thaiStamp(s.latest_event_at)}
            <br />
            ซิงก์สำเร็จล่าสุด {thaiStamp(s.last_checked_at)}
          </small>
          {s.sync_error && <Notice kind="error">{s.sync_error}</Notice>}
        </>
      )}
    </div>
  );
}
function ParcelGroup({
  booking,
  direction,
}: {
  booking: TrackingBooking;
  direction: Direction;
}) {
  const { shipments } = useTracking();
  const [adding, setAdding] = useState(false);
  const group = shipments.filter(
    (s) => s.booking_id === booking.id && s.direction === direction,
  );
  const active = group.filter((s) => !s.archived_at);
  return (
    <div className="ems-stack">
      <h3>พัสดุ{directions[direction]}</h3>
      {active.map((s) => (
        <ParcelEditor
          key={s.id + s.revision}
          active={active}
          booking={booking}
          direction={direction}
          shipment={s}
        />
      ))}
      {(!active.length || adding) && (
        <ParcelEditor
          key={"new" + active.length}
          active={active}
          booking={booking}
          direction={direction}
        />
      )}
      {!!active.length && (
        <button
          type="button"
          className="text-button"
          onClick={() => setAdding(!adding)}
        >
          {adding ? "ปิดช่องเพิ่มเลข" : "+ เพิ่มพัสดุ" + directions[direction]}
        </button>
      )}
      {group.some((s) => s.archived_at) && (
        <details>
          <summary>เลขเดิมก่อนแก้ไข</summary>
          {group
            .filter((s) => s.archived_at)
            .map((s) => (
              <div key={s.id}>
                <Barcode shipment={s} />
              </div>
            ))}
        </details>
      )}
    </div>
  );
}
export function ShipmentPanel({ booking }: { booking: TrackingBooking }) {
  const { loading } = useTracking();
  return (
    <section className="ems-panel ems-stack">
      <h2 className="ems-line">
        <Package size={18} />
        ข้อมูลติดตามพัสดุ
      </h2>
      <TrackingNotice />
      <small>กดบันทึกเลขแยกแต่ละพัสดุ • ใช้กล้องที่บันทึกในคิวแล้ว</small>
      <Feedback />
      {loading && <small role="status">กำลังโหลดพัสดุ…</small>}
      <div className="ems-pair">
        <ParcelGroup booking={booking} direction="outbound" />
        <ParcelGroup booking={booking} direction="return" />
      </div>
    </section>
  );
}
export function ManageParcels({
  booking,
  children,
}: {
  booking: TrackingBooking;
  children?: ReactNode;
}) {
  const { manage } = useTracking();
  return (
    <>
      <button
        type="button"
        className="text-button ems-manage"
        onClick={() => manage(booking)}
      >
        {children ?? (
          <>
            <Plus size={13} />
            จัดการพัสดุ
          </>
        )}
      </button>
    </>
  );
}
export function DeliveryCell({
  booking,
  unit,
}: {
  booking: TrackingBooking;
  unit: string;
}) {
  const { shipments, error, loading } = useTracking();
  return (
    <div className="ems-cell">
      {!loading && error && <small>โหลดพัสดุไม่ได้</small>}
      {shipments
        .filter(
          (s) =>
            !s.archived_at &&
            s.booking_id === booking.id &&
            s.shipment_units.some((u) => u.unit_id === unit),
        )
        .map((s) => (
          <div key={s.id}>
            <span>{directions[s.direction]} · </span>
            <Barcode shipment={s} />
            <ShipmentBadge shipment={s} />
            {isException(s) && s.sync_error && <small>ซิงก์ไม่สำเร็จ</small>}
            <ShipmentActions shipment={s} />
          </div>
        ))}
      <ManageParcels booking={booking} />
    </div>
  );
}
