"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Table2,
  X,
} from "lucide-react";
import type { Booking, BookingInput, Catalog } from "@/lib/types";
import { bookingTableColumns, bookingTableRows } from "@/lib/booking-table";
import { thaiDate, todayBangkok } from "@/lib/dates";
import { supportsAppointment } from "@/lib/preparation";
import { BookingForm } from "./booking-form";
import { Notice, StatusBadge } from "./ui";

export function BookingSidebar({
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
  onRefresh,
  onNavigate,
  onShowCalendar,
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
  onRefresh: () => void;
  onNavigate: (direction: "prev" | "next") => void;
  onShowCalendar: (date: string) => void;
  demoBookings?: Booking[];
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [success, setSuccess] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    element.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, [open]);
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
    <>
      <button
        className="queue-sidebar-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(true)}
      >
        <Table2 size={20} />
        <span>ตารางคิว</span>
        <ChevronLeft size={16} />
      </button>
      <dialog
        ref={dialog}
        id={id}
        className="queue-sidebar"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <header className="queue-sidebar-header">
          <div>
            <span className="eyebrow">RENTAL QUEUE</span>
            <h2 id={`${id}-title`}>
              <Table2 size={22} />
              ตารางคิวเช่ากล้อง
            </h2>
            <p>ใช้ข้อมูลเดียวกับปฏิทิน • คลิกชื่อกล้องเพื่อแก้ไขทั้งคิว</p>
          </div>
          <button
            className="icon-button bordered"
            aria-label="ปิดตารางคิว"
            onClick={() => setOpen(false)}
          >
            <X size={20} />
          </button>
        </header>
        <div className="queue-sidebar-toolbar">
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
              onClick={() => {
                setSuccess("");
                setAdding(true);
              }}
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
                  allRows.filter(
                    (row) => !value || row.camera.model_id === value,
                  ).length
                }
              </span>
            </button>
          ))}
        </div>
        <div
          className="queue-sidebar-body"
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-tab-${Math.max(
            0,
            tabs.findIndex(([value]) => value === model),
          )}`}
        >
          {success && <Notice kind="success">{success}</Notice>}
          {error && (
            <Notice kind="error">
              {error}{" "}
              <button className="text-button" onClick={onRefresh}>
                ลองอีกครั้ง
              </button>
            </Notice>
          )}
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
                setSuccess("บันทึกคิวแล้ว ตารางและปฏิทินอัปเดตพร้อมกัน");
                onSaved(input);
              }}
            />
          )}
          <div className="queue-table-summary">
            <strong>{rows.length} รายการกล้อง</strong>
            <span>ช่วงวันและตัวกรองเดียวกับปฏิทิน • เรียงตามกำหนดส่ง</span>
          </div>
          <div
            className="queue-table-scroll queue-records"
            role="region"
            aria-label="ตารางคิว เลื่อนได้ทั้งแนวตั้งและแนวนอน"
            tabIndex={0}
            aria-busy={loading || opening}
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
                    <td colSpan={7} className="queue-table-empty" role="status">
                      กำลังโหลดคิว…
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={7} className="queue-table-empty">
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
                        <time dateTime={booking.start_date}>
                          {thaiDate(booking.start_date, true)}
                        </time>
                        <button
                          className="text-button queue-calendar-link"
                          onClick={() => {
                            setOpen(false);
                            onShowCalendar(booking.start_date);
                          }}
                          aria-label={`ดูคิว MQS-${booking.reference} ในปฏิทิน`}
                        >
                          <CalendarDays size={14} />
                          ดูในปฏิทิน
                        </button>
                      </td>
                      <td>
                        <time dateTime={returnDate}>
                          {thaiDate(returnDate, true)}
                        </time>
                        {returnDate !== booking.end_date && (
                          <small>
                            สิ้นสุดเช่า {thaiDate(booking.end_date)}
                          </small>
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
                        <StatusBadge status={booking.status} />
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="queue-table-empty">
                      ยังไม่มีคิวตามช่วงวันและตัวกรองที่เลือก
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="queue-table-hint">
            เลื่อนตารางขึ้นลงหรือซ้ายขวาเพื่อดูข้อมูลครบทุกคอลัมน์ •
            คิวที่มีหลายกล้องแสดงหนึ่งแถวต่อกล้อง
          </p>
        </div>
      </dialog>
    </>
  );
}
