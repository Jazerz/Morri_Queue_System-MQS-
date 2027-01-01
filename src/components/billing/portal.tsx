"use client";
import { useState } from "react";
import { openPortal } from "@/app/checkout/actions";
export function Portal({ cancel }: { cancel: boolean }) {
  const [busy, set] = useState(false),
    [error, report] = useState(false);
  async function visit(stop: boolean) {
    if (
      busy ||
      (stop &&
        !confirm("ไปที่ Stripe เพื่อยืนยันการยกเลิกการต่ออายุอัตโนมัติ?"))
    )
      return;
    set(true);
    try {
      const url = await openPortal(stop);
      if (url) {
        window.location.assign(url);
        return;
      }
    } catch {}
    report(true);
    set(false);
  }
  return (
    <>
      <button
        className="mq-button"
        disabled={busy}
        onClick={() => visit(false)}
      >
        จัดการวิธีชำระเงิน
      </button>
      {cancel && (
        <button
          className="mq-button"
          disabled={busy}
          onClick={() => visit(true)}
        >
          ยกเลิกการต่ออายุอัตโนมัติ
        </button>
      )}
      {error && (
        <p role="alert">เปิดหน้าจัดการบัตรไม่ได้ กรุณาลองใหม่ภายหลัง</p>
      )}
    </>
  );
}
