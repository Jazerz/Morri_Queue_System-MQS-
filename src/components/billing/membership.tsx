import Link from "next/link";
import {
  hasAccess,
  remaining,
  reminder,
  thaiDate,
  titles,
  money,
  methods,
  openCard,
  type Membership,
  type Method,
  type Paid,
} from "@/lib/billing/plans";
import { Portal } from "./portal";
export type Payment = {
  created_at: string;
  paid_at: string | null;
  reference: string;
  plan: Paid;
  amount: number;
  method: Method;
  status: "paid" | "failed" | "pending" | "expired";
  receipt_url: string | null;
};
const states = {
  legacy: "สมาชิกเดิม ไม่มีกำหนดหมดอายุ",
  active: "ใช้งานอยู่",
  trialing: "กำลังทดลองใช้",
  expired: "หมดอายุ",
  canceled: "ยกเลิกแล้ว",
  past_due: "ค้างชำระ",
};
const paymentStates = {
  paid: "สำเร็จ",
  failed: "ไม่สำเร็จ",
  pending: "รอชำระ",
  expired: "หมดเวลา",
};
export function MembershipView({
  m,
  now,
  history,
  demo = false,
  portal = false,
}: {
  m: Membership;
  now: number;
  history: Payment[];
  demo?: boolean;
  portal?: boolean;
}) {
  const active = hasAccess(m, now),
    days = remaining(m, now),
    note = reminder(m, now);
  const dates = [
    ["เริ่มใช้", thaiDate(m.starts_at)],
    ["หมดอายุ", thaiDate(m.expires_at)],
    ["วิธีชำระเงิน", m.method ? methods[m.method] : "—"],
    ["ต่ออายุอัตโนมัติ", m.auto_renew ? "เปิด" : "ปิด"],
    ["รอบชำระถัดไป", m.auto_renew ? thaiDate(m.next_billing_at) : "—"],
  ];
  return (
    <div className="mq-billing mq-stack">
      <section className="mq-card mq-stack">
        <div className="mq-row">
          <h2>{titles[m.plan]}</h2>
          <strong>{active ? states[m.status] : states.expired}</strong>
        </div>
        {note && (
          <div role="status" className="mq-note">
            {note}
          </div>
        )}
        {m.expires_at && (
          <label>
            เหลืออีก {days} วัน
            <progress
              max={Math.max(
                1,
                Date.parse(m.expires_at) - Date.parse(m.starts_at),
              )}
              value={Math.max(0, Date.parse(m.expires_at) - now)}
            />
          </label>
        )}
        <dl>
          {dates.map(([k, v]) => (
            <div className="mq-row" key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mq-actions">
          {m.plan !== "legacy" && !openCard(m) && (
            <Link
              className="mq-button solid"
              href={demo ? "/billing-preview" : "/pricing"}
            >
              {m.plan === "trial" && active
                ? "อัปเกรดแพ็กเกจ"
                : "ต่ออายุสมาชิก"}
            </Link>
          )}
          {m.plan !== "legacy" && (
            <Link className="mq-button" href="/pricing">
              เปลี่ยนแพ็กเกจ
            </Link>
          )}
          {portal && <Portal cancel={m.auto_renew} />}
        </div>
        {openCard(m) && (
          <p>
            หากต้องการเปลี่ยนแพ็กเกจ
            ให้ยกเลิกการต่ออายุแล้วเลือกแพ็กเกจใหม่เมื่อสิ้นสุดรอบนี้
          </p>
        )}
      </section>
      <section className="mq-card mq-stack">
        <h2>ประวัติการชำระเงิน</h2>
        {history.length === 0 ? (
          <p>ยังไม่มีรายการชำระค่าสมาชิก</p>
        ) : (
          <div className="mq-table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {[
                    "วันที่ชำระ",
                    "เลขอ้างอิง",
                    "แพ็กเกจ",
                    "ยอดชำระ",
                    "วิธีชำระ",
                    "สถานะ",
                    "ใบเสร็จ",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.reference}>
                    <td>{thaiDate(p.paid_at)}</td>
                    <td>{p.reference}</td>
                    <td>{titles[p.plan]}</td>
                    <td>{money(p.amount)}</td>
                    <td>{methods[p.method]}</td>
                    <td>{paymentStates[p.status]}</td>
                    <td>
                      {p.receipt_url ? (
                        <a
                          target="_blank"
                          rel="noopener noreferrer"
                          href={p.receipt_url}
                        >
                          รับใบเสร็จ
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
