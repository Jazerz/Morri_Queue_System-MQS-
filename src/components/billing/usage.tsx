"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { benefits, limits, type Membership } from "@/lib/billing/plans";
import { reduceUsage } from "@/app/settings/billing/actions";
type Entry = { id: string; label: string; owner?: boolean };
export type Usage = { cameras: Entry[]; members: Entry[]; pendingPro: boolean };
export function UsagePanel({
  usage,
  plan,
}: {
  usage: Usage;
  plan: Membership["plan"];
}) {
  const { cameras, members, pendingPro } = usage;
  const cap = pendingPro ? limits.pro : benefits(plan),
    pro = limits.pro;
  const excess = cameras.length > pro.cameras || members.length > pro.members;
  const [error, report] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <section className="mq-card mq-stack">
      <h2>การใช้งานของร้าน</h2>
      {pendingPro && <p>ใช้จำนวนตามสิทธิ์ Pro ระหว่างรอชำระเงิน</p>}
      <div>
        กล้อง {cameras.length} / {cap.cameras} ตัว · ผู้ใช้ {members.length} /{" "}
        {cap.members} คน รวมเจ้าของ
      </div>
      {!cap.advanced &&
        !pendingPro &&
        (cameras.length >= 8 || members.length >= pro.members) && (
          <Link href="/pricing" className="underline">
            ต้องการเพิ่มกล้องหรือทีมงาน? ดูสิทธิ์ Max
          </Link>
        )}
      {cap.advanced && excess && (
        <details>
          <summary>เตรียมเปลี่ยนเป็น Pro</summary>
          <form
            className="mq-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const units = form.getAll("unit"),
                staff = form.getAll("staff");
              if (
                cameras.length - units.length > pro.cameras ||
                members.length - staff.length > pro.members
              ) {
                report("กรุณาเลือกปิดให้เหลือไม่เกิน 10 ตัว และผู้ใช้ 2 คน");
                return;
              }
              if (
                !window.confirm(
                  "ปิดใช้งานรายการที่เลือกทันที? โปรดตรวจคิวค้างก่อน ประวัติจะยังอยู่และยังไม่มีการเปลี่ยนแพ็กเกจ",
                )
              )
                return;
              start(async () => {
                const message = await reduceUsage(units, staff);
                report(message);
                if (!message) router.refresh();
              });
            }}
          >
            <p>
              เลือกรายการที่จะปิดทันทีให้เหลือไม่เกิน 10 ตัว และ 2 คน
              ตรวจสอบคิวเดิมก่อนปิด ประวัติจะยังอยู่
            </p>
            {(
              [
                ["unit", "กล้อง", cameras, pro.cameras],
                ["staff", "ผู้ใช้", members, pro.members],
              ] as const
            ).map(
              ([key, label, items, max]) =>
                items.length > max && (
                  <fieldset key={key}>
                    <legend>
                      {label} · เลือกปิดอย่างน้อย {items.length - max} รายการ
                    </legend>
                    {items.map((item) => (
                      <label key={item.id} className="mq-check py-2">
                        <input
                          type="checkbox"
                          name={key}
                          disabled={item.owner || busy}
                          value={item.id}
                        />
                        {item.label}
                        {item.owner ? " (เจ้าของ)" : ""}
                      </label>
                    ))}
                  </fieldset>
                ),
            )}
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="mq-button">
              ปิดใช้งานรายการที่เลือก
            </button>
          </form>
        </details>
      )}
    </section>
  );
}
