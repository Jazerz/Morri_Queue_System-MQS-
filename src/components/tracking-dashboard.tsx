"use client";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  ClipboardCheck,
  Clock3,
  PackageCheck,
  RefreshCw,
  Search,
  Truck,
  Undo2,
} from "lucide-react";
import { PageHeading, Empty } from "./ui";
import {
  TrackingProvider,
  TrackingNotice,
  ShipmentActions,
  ShipmentBadge,
  Barcode,
  ManageParcels,
  useTracking,
} from "./shipments";
import {
  directions,
  deliveredMessage,
  recipientName,
  statusLabels,
  thaiStamp,
  isEMS,
  normalizeTracking,
  type TrackingBooking,
  type TrackingStatus,
  type Shipment,
} from "@/lib/tracking";
import {
  trackingRows,
  emsAlerts,
  countMetrics,
  matchesMetric,
  metricLabels,
  riskLabels,
  returnPostingDay,
} from "@/lib/tracking-dashboard";
import { thaiDate } from "@/lib/dates";
type Props = {
  bookings: TrackingBooking[];
  demo?: Shipment[];
  advanced?: boolean;
  automatic?: boolean;
  returnAddress?: string;
};
const icons = [
  Clock3,
  Truck,
  PackageCheck,
  Undo2,
  ClipboardCheck,
  AlertTriangle,
  ArrowUpRight,
];
const statusFilters = {
  pending_tracking: statusLabels.pending_tracking,
  accepted: "รับเข้าระบบ",
  in_transit: "ระหว่างการขนส่ง",
  out_for_delivery: "อยู่ระหว่างการนำส่งถึงผู้รับ",
  delivered: statusLabels.delivered,
  delivery_failed: statusLabels.delivery_failed,
  not_found: statusLabels.not_found,
} satisfies Partial<Record<TrackingStatus, string>>;
const defaults = {
  search: "",
  model: "",
  unit: "",
  status: "",
  direction: "",
  from: "",
  to: "",
  problem: false,
  risk: false,
};
export function TrackingDashboard({
  bookings,
  demo,
  advanced = !!demo,
  automatic,
  returnAddress = demo ? "ที่อยู่ร้านตัวอย่าง กรุงเทพฯ" : "",
}: Props) {
  return (
    <TrackingProvider
      bookings={
        demo ? bookings.map((b) => ({ ...b, shopName: "Morii" })) : bookings
      }
      demo={demo}
      returnAddress={returnAddress}
    >
      <Dashboard
        bookings={bookings}
        advanced={advanced}
        automatic={automatic}
        demo={demo}
      />
    </TrackingProvider>
  );
}
function Dashboard({ bookings, advanced, automatic, demo }: Props) {
  const t = useTracking();
  const rows = useMemo(
    () => trackingRows(bookings, t.shipments, new Date(), undefined, advanced),
    [bookings, t.shipments, advanced],
  );
  const reload = t.reload;
  useEffect(() => {
    if (!advanced || demo) return;
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, 300000);
    return () => clearInterval(timer);
  }, [advanced, demo, reload]);
  const alerts = advanced && !t.loading && !t.error ? emsAlerts(rows) : [];
  const counts = countMetrics(rows);
  const [metric, setMetric] = useState(-1);
  const [f, set] = useState(defaults);
  const cameras = bookings
    .filter((b) => isEMS(b.delivery_name))
    .flatMap((b) => b.booking_cameras);
  const models = new Map(cameras.map((c) => [c.model_id, c.model_name]));
  const units = new Map(
    cameras
      .filter((c) => !f.model || f.model === c.model_id)
      .map((c) => [c.unit_id, c.unit_code]),
  );
  const q = f.search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const { booking: b, shipment: s, direction, cameras } = row;
    return (
      (metric < 0 || matchesMetric(row, metric)) &&
      (!q ||
        b.customer_name.toLowerCase().includes(q) ||
        recipientName(b, direction).toLowerCase().includes(q) ||
        ("mqs-" + b.reference).includes(q) ||
        ("mqs-" + String(b.reference).padStart(5, "0")).includes(q) ||
        s?.tracking_number.includes(normalizeTracking(q))) &&
      ((!f.model && !f.unit) ||
        cameras.some(
          (c) =>
            (!f.model || c.model_id === f.model) &&
            (!f.unit || c.unit_id === f.unit),
        )) &&
      (!f.direction || direction === f.direction) &&
      (!f.status || (s?.tracking_status ?? "pending_tracking") === f.status) &&
      (!f.from || b.start_date >= f.from) &&
      (!f.to || b.start_date <= f.to) &&
      (!f.problem || row.problem) &&
      (!f.risk || row.risk.level === 2)
    );
  });
  return (
    <>
      <PageHeading
        eyebrow="การจัดส่ง EMS"
        title="ติดตามพัสดุ"
        description="คิวที่จองหรือส่งมอบแล้ว • ตรวจกล้องและอุปกรณ์ก่อนยืนยันคืนทุกครั้ง"
      >
        <button
          className="button primary"
          disabled={t.busy || t.loading || !!t.error}
          onClick={() => t.sync(null)}
        >
          <RefreshCw size={17} />
          {t.busy ? "กำลังอัปเดต…" : "อัปเดตสถานะทั้งหมด"}
        </button>
      </PageHeading>
      <TrackingNotice />
      {!demo && (
        <p className="subtle mb-3">
          {!advanced
            ? "อัปเดต EMS ได้ด้วยตนเอง · Max เพิ่มการติดตามอัตโนมัติและแจ้งเตือนในแอป"
            : automatic
              ? "เปิดรับการอัปเดต EMS ตามรอบแล้ว ตรวจสอบเวลาซิงก์ล่าสุดในตาราง"
              : "ยังไม่ได้เปิดอัปเดต EMS อัตโนมัติ การแจ้งเตือนใช้สถานะล่าสุดที่บันทึกไว้"}
        </p>
      )}
      {alerts.length > 0 && (
        <details className="mq-note mb-4" open>
          <summary>แจ้งเตือน EMS · {alerts.length} รายการ</summary>
          {alerts.map((a) => (
            <div className="mt-2" key={a.id}>
              <b>{a.title}</b> · {a.detail}
            </div>
          ))}
        </details>
      )}
      <div className="ems-metrics">
        {(advanced ? metricLabels : metricLabels.slice(0, -1)).map(
          (label, i) => {
            const Icon = icons[i];
            return (
              <button
                key={label}
                aria-pressed={metric === i}
                onClick={() => setMetric(metric === i ? -1 : i)}
              >
                <span>
                  <Icon size={18} />
                  <b>{t.loading || t.error ? "—" : counts[i]}</b>{" "}
                  {i === 0 || i === 6 ? "คิว" : "ชิ้น"}
                </span>
                {label}
              </button>
            );
          },
        )}
      </div>
      <section className="panel ems-workspace">
        <div className="ems-filters">
          <label className="ems-search">
            <span>
              <Search size={14} /> ค้นหา
            </span>
            <input
              placeholder="เลขพัสดุ ชื่อลูกค้า หรือรหัสคิว"
              value={f.search}
              onChange={(e) => set({ ...f, search: e.target.value })}
            />
          </label>
          <label>
            รุ่นกล้อง
            <select
              value={f.model}
              onChange={(e) => set({ ...f, model: e.target.value, unit: "" })}
            >
              <option value="">ทุกรุ่น</option>
              {[...models].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            ตัวกล้อง
            <select
              value={f.unit}
              onChange={(e) => set({ ...f, unit: e.target.value })}
            >
              <option value="">ทุกตัว</option>
              {[...units].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="ems-status-filter">
            สถานะพัสดุ
            <select
              value={f.status}
              onChange={(e) => set({ ...f, status: e.target.value })}
            >
              <option value="">ทุกสถานะ</option>
              {Object.entries(statusFilters).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            ทิศทาง
            <select
              value={f.direction}
              onChange={(e) => set({ ...f, direction: e.target.value })}
            >
              <option value="">ทั้งสองขา</option>
              <option value="outbound">ขาไป</option>
              <option value="return">ขากลับ</option>
            </select>
          </label>
          <label>
            เริ่มเช่าตั้งแต่
            <input
              type="date"
              value={f.from}
              onChange={(e) => set({ ...f, from: e.target.value })}
            />
          </label>
          <label>
            ถึงวันที่
            <input
              type="date"
              value={f.to}
              onChange={(e) => set({ ...f, to: e.target.value })}
            />
          </label>
        </div>
        <div className="ems-line ems-controls">
          <label>
            <input
              type="checkbox"
              checked={f.problem}
              onChange={(e) => set({ ...f, problem: e.target.checked })}
            />
            เฉพาะพัสดุมีปัญหา
          </label>
          {advanced && (
            <label>
              <input
                type="checkbox"
                checked={f.risk}
                onChange={(e) => set({ ...f, risk: e.target.checked })}
              />
              เฉพาะคิวเสี่ยง
            </label>
          )}
          <button
            className="text-button"
            onClick={() => {
              set(defaults);
              setMetric(-1);
            }}
          >
            ล้างตัวกรอง
          </button>
        </div>
        {t.loading ? (
          <p role="status">กำลังโหลดพัสดุ…</p>
        ) : t.error ? null : !filtered.length ? (
          <Empty
            title="ไม่พบรายการพัสดุ"
            description="ตรวจสอบตัวกรองหรือเพิ่มคิว EMS ในตารางคิว"
          />
        ) : (
          <>
            <h2>
              {metricLabels[metric] ?? "รายการพัสดุ"} · {filtered.length} รายการ
            </h2>
            <div className="ems-scroll">
              <table className="ems-table">
                <thead>
                  <tr>
                    {[
                      "คิว / ผู้รับ",
                      "กล้อง / ตัวที่",
                      "วันเช่าและส่งคืน",
                      "พัสดุ",
                      "สถานะ / สถานที่ล่าสุด",
                      "ซิงก์สำเร็จล่าสุด",
                      ...(advanced ? ["ความเสี่ยง"] : []),
                      "จัดการ",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(
                    ({ booking: b, shipment: s, cameras, risk, direction }) => (
                      <tr key={s?.id ?? b.id + direction}>
                        <td>
                          <strong>MQS-{b.reference}</strong>
                          <div>ผู้รับ {recipientName(b, direction)}</div>
                          {direction === "return" && (
                            <div className="ems-sender">
                              ผู้ส่ง {b.customer_name}
                            </div>
                          )}
                          <button
                            type="button"
                            className="ems-details"
                            aria-label="ดูรายละเอียดการส่ง"
                            aria-haspopup="dialog"
                            onClick={() =>
                              t.details(s ?? { booking_id: b.id, direction })
                            }
                          >
                            ดูรายละเอียด
                          </button>
                        </td>
                        <td>
                          {cameras.map((c) => (
                            <div key={c.unit_id}>
                              {c.model_name} #{c.unit_number}
                            </div>
                          ))}
                        </td>
                        <td>
                          <div>เริ่มเช่า {thaiDate(b.start_date)}</div>
                          <div>
                            กำหนดส่งคืน {thaiDate(returnPostingDay(b.end_date))}
                          </div>
                          {cameras[0] && (
                            <div>
                              เผื่อคืนถึง {thaiDate(cameras[0].blocked_end)}
                            </div>
                          )}
                        </td>
                        <td>
                          <b>{directions[direction]}</b>
                          <br />
                          {s ? <Barcode shipment={s} /> : <span>—</span>}
                        </td>
                        <td>
                          <ShipmentBadge shipment={s} />
                          {s?.tracking_status === "delivered" && (
                            <div>{deliveredMessage(direction)}</div>
                          )}
                          <div>{s?.latest_location}</div>
                          {s?.sync_error && (
                            <div className="ems-error">{s.sync_error}</div>
                          )}
                        </td>
                        <td>{thaiStamp(s?.last_checked_at ?? null)}</td>
                        {advanced && (
                          <td>
                            <b className={"ems-risk-" + risk.level}>
                              {riskLabels[risk.level]}
                            </b>
                            {risk.reasons.map((reason) => (
                              <div key={reason}>{reason}</div>
                            ))}
                          </td>
                        )}
                        <td>
                          {s && <ShipmentActions shipment={s} />}
                          <ManageParcels booking={b}>
                            {s ? "แก้ไขพัสดุ" : "เพิ่มเลขพัสดุ"}
                          </ManageParcels>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
