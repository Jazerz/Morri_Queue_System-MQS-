"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  statuses,
  type Booking,
  type BookingInput,
  type Catalog,
  type Status,
} from "@/lib/types";
import {
  bookingTableColumns,
  bookingTableRows,
  rentalDateRange,
} from "@/lib/booking-table";
import { thaiDate, todayBangkok } from "@/lib/dates";
import { supportsAppointment } from "@/lib/preparation";
import { BookingForm } from "./booking-form";

export function BookingTableView({
  catalog,
  bookings,
  model,
  unit,
  range,
  loading,
  error,
  opening,
  onModelChange,
  onOpen,
  onSaved,
  onStatusChange,
  onRefresh,
  onNavigate,
  calendarHref,
  demoBookings,
}: {
  catalog: Catalog;
  bookings: Booking[];
  model: string;
  unit: string;
  range: { start: string; end: string };
  loading: boolean;
  error: string;
  opening: boolean;
  onModelChange: (id: string) => void;
  onOpen: (id: string) => void;
  onSaved: (input: BookingInput) => void;
  onStatusChange: (booking: Booking, status: Status) => Promise<void>;
  onRefresh: () => void;
  onNavigate: (direction: "prev" | "next") => void;
  calendarHref: string;
  demoBookings?: Booking[];
}) {
  const [adding, setAdding] = useState(false);
  const [changingStatus, setChangingStatus] = useState<string | null>(null);
  const id = useId();
  const rows = bookingTableRows(bookings, model, unit);
  const allRows = bookingTableRows(bookings, "", unit);
  const models = new Map(catalog.models.map((m) => [m.id, m.name]));
  for (const { camera } of allRows) {
    if (!models.has(camera.model_id))
      models.set(camera.model_id, camera.model_name);
  }
  const tabs = [["", "ทุกรุ่นกล้อง"], ...models.entries()];
  const today = todayBangkok();
  return (
    <section className="booking-table-panel" aria-label="ตารางคิวเช่ากล้อง">
      <div className="queue-table-toolbar">
        <div className="button-row">
          <button
            className="icon-button bordered"
            aria-label="ช่วงก่อนหน้าในตาราง"
            disabled={adding}
            onClick={() => onNavigate("prev")}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            {thaiDate(range.start, true)} – {thaiDate(range.end, true)}
          </span>
          <button
            className="icon-button bordered"
            aria-label="ช่วงถัดไปในตาราง"
            disabled={adding}
            onClick={() => onNavigate("next")}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="button-row">
          <button
            className={`icon-button ${loading ? "refreshing" : ""}`}
            aria-label="โหลดตารางล่าสุด"
            onClick={onRefresh}
          >
            <RefreshCw size={17} />
          </button>
          <button
            className="button primary small"
            disabled={adding}
            onClick={() => setAdding(true)}
          >
            <Plus size={17} />
            เพิ่มคิวในตาราง
          </button>
        </div>
      </div>
      <div
        className="queue-model-tabs"
        role="tablist"
        aria-label="รุ่นกล้องในตาราง"
        onKeyDown={(event) => {
          const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
          if (!keys.includes(event.key) || adding) return;
          event.preventDefault();
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "[role=tab]",
            ),
          );
          const current = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? buttons.length - 1
                : (current +
                    (event.key === "ArrowRight" ? 1 : -1) +
                    buttons.length) %
                  buttons.length;
          buttons[next].focus();
          onModelChange(tabs[next][0]);
        }}
      >
        {tabs.map(([value, name], index) => (
          <button
            key={value}
            id={`${id}-tab-${index}`}
            role="tab"
            aria-selected={model === value}
            aria-controls={`${id}-panel`}
            tabIndex={model === value ? 0 : -1}
            disabled={adding}
            onClick={() => onModelChange(value)}
          >
            {name}
            <span>
              {
                allRows.filter((row) => !value || row.camera.model_id === value)
                  .length
              }
            </span>
          </button>
        ))}
      </div>
      <div
        className="queue-table-body"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${Math.max(
          0,
          tabs.findIndex(([value]) => value === model),
        )}`}
      >
        {adding && (
          <BookingForm
            catalog={catalog}
            layout="table"
            initialModelId={model || undefined}
            initialDate={
              today >= range.start && today <= range.end ? today : range.start
            }
            demoBookings={demoBookings}
            onClose={() => setAdding(false)}
            onSaved={(input) => {
              setAdding(false);
              onSaved(input);
            }}
          />
        )}
        <div className="queue-table-summary">
          <strong>{rows.length} รายการกล้อง</strong>
          <span>กรองตามช่วงวันที่ที่แสดง • เรียงตามกำหนดส่ง</span>
        </div>
        <div
          className="queue-table-scroll queue-records"
          role="region"
          aria-label="ตารางคิว เลื่อนได้ทั้งแนวตั้งและแนวนอน"
          tabIndex={0}
          aria-busy={loading || opening || changingStatus !== null}
        >
          <table className="queue-table">
            <caption className="sr-only">
              คิวเช่ากล้องแยกตามรุ่นในช่วงปฏิทินที่แสดง
            </caption>
            <thead>
              <tr>
                {bookingTableColumns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={bookingTableColumns.length}
                    className="queue-table-empty"
                    role="status"
                  >
                    กำลังโหลดคิว…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td
                    colSpan={bookingTableColumns.length}
                    className="queue-table-empty"
                  >
                    โหลดคิวไม่สำเร็จ กรุณาลองอีกครั้ง
                  </td>
                </tr>
              ) : rows.length ? (
                rows.map(({ booking, camera, dispatchDate, returnDate }) => (
                  <tr key={camera.id}>
                    <td>
                      <button
                        className="queue-edit-button"
                        disabled={opening}
                        onClick={() => onOpen(booking.id)}
                        aria-label={`แก้ไขคิว MQS-${booking.reference} ${camera.unit_code}`}
                      >
                        <strong>{camera.model_name}</strong>
                        <span>
                          {camera.unit_code} · ตัวที่ {camera.unit_number} ·{" "}
                          {camera.color}
                        </span>
                      </button>
                      <small>
                        MQS-{String(booking.reference).padStart(5, "0")}
                      </small>
                    </td>
                    <td>
                      <strong>{booking.customer_name}</strong>
                      <small>{booking.phone}</small>
                    </td>
                    <td className="queue-address">
                      {booking.address || "ยังไม่ระบุที่อยู่ / จุดนัดรับ"}
                    </td>
                    <td>
                      <span className="queue-rental-dates">
                        {rentalDateRange(booking.start_date, booking.end_date)}
                      </span>
                      <Link
                        className="text-button queue-calendar-link"
                        href={`${calendarHref}?date=${booking.start_date}`}
                        aria-label={`ดูคิว MQS-${booking.reference} ในปฏิทิน`}
                      >
                        <CalendarDays size={14} />
                        ดูในปฏิทิน
                      </Link>
                    </td>
                    <td>
                      <time dateTime={returnDate}>
                        {thaiDate(returnDate, true)}
                      </time>
                      {returnDate !== booking.end_date && (
                        <small>สิ้นสุดเช่า {thaiDate(booking.end_date)}</small>
                      )}
                      {returnDate !== booking.end_date && (
                        <small>
                          นัดคืน{" "}
                          {booking.return_appointment_time?.slice(0, 5) ||
                            "ยังไม่ระบุเวลา"}
                        </small>
                      )}
                      {camera.blocked_end > booking.end_date && (
                        <small>
                          เผื่อคืนถึง {thaiDate(camera.blocked_end)}
                        </small>
                      )}
                    </td>
                    <td>
                      <strong>{booking.delivery_name}</strong>
                      <small>
                        กำหนดส่ง{" "}
                        <time dateTime={dispatchDate}>
                          {thaiDate(dispatchDate, true)}
                        </time>
                      </small>
                      {supportsAppointment(booking.delivery_name) && (
                        <small>
                          เวลานัด{" "}
                          {booking.appointment_time?.slice(0, 5) ||
                            "ยังไม่ระบุเวลา"}
                        </small>
                      )}
                    </td>
                    <td>
                      <select
                        className={`queue-status-select status-${booking.status}`}
                        aria-label={`สถานะคิว MQS-${booking.reference} ${camera.unit_code}`}
                        title="เปลี่ยนสถานะกล้องทุกตัวในคิวนี้"
                        value={booking.status}
                        disabled={loading || opening || changingStatus !== null}
                        onChange={async (event) => {
                          const nextStatus = event.target.value as Status;
                          if (
                            nextStatus === booking.status ||
                            changingStatus !== null
                          )
                            return;
                          setChangingStatus(booking.id);
                          try {
                            await onStatusChange(booking, nextStatus);
                          } finally {
                            setChangingStatus(null);
                          }
                        }}
                      >
                        {Object.entries(statuses).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      {changingStatus === booking.id && (
                        <small role="status">กำลังบันทึก…</small>
                      )}
                    </td>
                    <td className="queue-notes">{booking.notes || "—"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={bookingTableColumns.length}
                    className="queue-table-empty"
                  >
                    ยังไม่มีคิวตามช่วงวันและตัวกรองที่เลือก
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="queue-table-hint">
          เลื่อนตารางขึ้นลงหรือซ้ายขวาเพื่อดูข้อมูลครบทุกคอลัมน์ •
          คิวที่มีหลายกล้องแสดงหนึ่งแถวต่อกล้อง •
          เปลี่ยนสถานะแล้วมีผลกับกล้องทุกตัวในคิวเดียวกัน
        </p>
      </div>
    </section>
  );
}
