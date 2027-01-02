"use client";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { CreditCard, QrCode, ShieldCheck } from "lucide-react";
import {
  calendarEnd,
  benefits,
  monthly,
  cyclePlan,
  money,
  saving,
  thaiDate,
  titles,
  methods,
  type Method,
  type Paid,
  type Prices,
} from "@/lib/billing/plans";
import { beginCheckout, checkPayment } from "@/app/checkout/actions";

const messages = {
  waiting: "กำลังรอการชำระเงิน",
  processing: "กำลังตรวจสอบการชำระเงิน",
  paid: "ชำระเงินสำเร็จ",
  failed: "ชำระเงินไม่สำเร็จ",
  expired: "QR Code หมดอายุ",
};
type Stage = keyof typeof messages;
export type Result = {
  id: string;
  status: Stage;
  qr?: string;
  url?: string;
  start?: string;
  end?: string;
};
type Props = {
  plan: Paid;
  shop: string;
  rates: Prices;
  time: number;
  extend?: number;
  demo?: boolean;
  enabled: boolean;
  order?: string;
  orderMethod?: Method;
  blocked?: string;
};

export function Checkout({
  plan,
  shop,
  rates,
  time,
  extend,
  demo = false,
  enabled,
  order,
  orderMethod,
  blocked,
}: Props) {
  const [method, select] = useState<Method>(orderMethod ?? "promptpay");
  const [result, set] = useState<Result | undefined>(
    order ? { id: order, status: "processing" } : undefined,
  );
  const [busy, loading] = useState(false),
    lock = useRef(false);
  const [error, report] = useState("");
  const [toast, notify] = useState("");
  useEffect(() => {
    if (!toast) return;
    const handle = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(handle);
  }, [toast]);
  const start = method === "promptpay" && extend ? extend : time;
  const end = calendarEnd(start, plan);
  const amount = rates[plan],
    discount = !monthly(plan) ? saving(rates, plan) : 0;
  const waiting =
    result?.status === "waiting" || result?.status === "processing";
  const id = result?.id;
  const settled = result?.status === "paid";
  useEffect(() => {
    if (demo || !id || !waiting) return;
    let stopped = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await checkPayment(id!);
        if (!stopped) {
          if ("error" in response) {
            report(response.error);
          } else {
            report("");
            set((prev) => ({ ...prev, ...response }));
            if (response.status === "paid") notify("เปิดใช้งานสมาชิกแล้ว");
          }
        }
      } catch {
        if (!stopped) report("กำลังเชื่อมต่อใหม่ กรุณารอสักครู่");
      }
      if (!stopped) timer = setTimeout(poll, 3500);
    }
    timer = setTimeout(poll, 1200);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [demo, id, waiting]);
  async function begin() {
    if (lock.current || !enabled || demo || !amount) return;
    if (
      !window.confirm(
        method === "card"
          ? "ยืนยันการสมัครแบบต่ออายุอัตโนมัติผ่าน Stripe?"
          : "สร้าง QR Code สำหรับชำระครั้งนี้?",
      )
    )
      return;
    lock.current = true;
    loading(true);
    report("");
    try {
      const r = await beginCheckout(plan, method, amount);
      if ("error" in r) report(r.error);
      else if (r.url) window.location.assign(r.url);
      else {
        set(r);
        if (r.qr) notify("สร้าง QR Code พร้อมเพย์แล้ว");
      }
    } catch {
      report("เชื่อมต่อไม่ได้ กรุณาลองอีกครั้ง");
    } finally {
      lock.current = false;
      loading(false);
    }
  }
  const rows = [
    ["แพ็กเกจ", titles[plan]],
    ["ชื่อร้าน", shop],
    [
      "สิทธิ์ของร้าน",
      "กล้อง " +
        benefits(plan).cameras +
        " ตัว · ผู้ใช้ " +
        benefits(plan).members +
        " คน",
    ],
    ["ระยะเวลา", monthly(plan) ? "1 เดือน" : "1 ปี"],
    settled
      ? ["เริ่มเป็นสมาชิก", thaiDate(result.start ?? start)]
      : ["เริ่มใช้งานโดยประมาณ", thaiDate(start)],
    settled
      ? ["หมดอายุ", thaiDate(result.end ?? end)]
      : ["หมดอายุโดยประมาณ", thaiDate(end)],
    ["ราคาสมาชิก", money(amount)],
    ["ส่วนลดเพิ่มเติม", "—"],
  ];
  return (
    <div className="mq-columns">
      {toast && (
        <div role="status" className="mq-toast">
          {toast}
        </div>
      )}
      <section className="mq-card mq-stack">
        <div className="mq-row">
          <h2>สรุปคำสั่งซื้อ</h2>
          <Link
            href={
              demo
                ? "/billing-preview?plan=" +
                  cyclePlan(benefits(plan).advanced, monthly(plan))
                : "/pricing"
            }
          >
            เปลี่ยนแพ็กเกจ
          </Link>
        </div>
        <dl>
          {rows.map(([k, v]) => (
            <div key={k} className="mq-row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
          <div className="mq-row mq-total">
            <dt>ยอดชำระ (THB)</dt>
            <dd>{money(amount)}</dd>
          </div>
        </dl>
        {discount > 0 && (
          <p>
            ประหยัด {money(discount)} เมื่อเทียบกับการชำระรายเดือน 12 ครั้ง
            รวมในราคาแล้ว
          </p>
        )}
        {!settled && (
          <p>วันที่จริงขึ้นอยู่กับเวลาที่ยืนยันการชำระเงิน ตามเวลาประเทศไทย</p>
        )}
      </section>
      <section className="mq-card mq-stack">
        <h2>วิธีชำระเงิน</h2>
        <div className="mq-actions">
          {(["promptpay", "card"] as const).map((m) => (
            <button
              key={m}
              className="mq-choice"
              disabled={!demo && (busy || waiting || result?.status === "paid")}
              aria-pressed={method === m}
              onClick={() => {
                select(m);
                set(undefined);
                report("");
              }}
            >
              {m === "card" ? <CreditCard size={18} /> : <QrCode size={18} />}
              {methods[m]}
            </button>
          ))}
        </div>
        {method === "card" ? (
          <p>
            ชำระผ่าน Stripe และต่ออายุอัตโนมัติทุก
            {monthly(plan) ? "เดือน" : "ปี"} รอบถัดไปประมาณ{" "}
            {thaiDate(settled ? (result.end ?? end) : end)}{" "}
            ยกเลิกได้ก่อนถึงรอบถัดไปที่หน้าสมาชิกและการชำระเงิน
          </p>
        ) : (
          <p>
            ชำระครั้งเดียว ต้องสแกน QR Code ใหม่ทุกครั้งที่ต่ออายุ
            ไม่มีการหักเงินอัตโนมัติ
          </p>
        )}
        {demo && (
          <label>
            จำลองสถานะ
            <select
              value={result?.status ?? ""}
              onChange={(e) =>
                set(
                  e.target.value
                    ? {
                        id: "DEMO",
                        status: e.target.value as Stage,
                        end: new Date(end).toISOString(),
                      }
                    : undefined,
                )
              }
            >
              <option value="">ก่อนชำระเงิน</option>
              {Object.entries(messages).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {method === "promptpay" &&
          result?.status === "waiting" &&
          (demo || result.qr) && (
            <>
              <h3>สแกน QR Code เพื่อชำระเงิน</h3>
              <p>เปิดแอปธนาคารของคุณและสแกน QR Code ด้านล่าง</p>
              {demo ? (
                <div className="mq-qr">
                  <QrCode size={52} />
                  ตัวอย่างเท่านั้น สแกนไม่ได้
                </div>
              ) : (
                result.qr && (
                  // eslint-disable-next-line @next/next/no-img-element -- Private short-lived Stripe QR must not be cached by the image optimizer.
                  <img
                    className="mq-qr"
                    src={result.qr}
                    referrerPolicy="no-referrer"
                    alt="QR Code พร้อมเพย์จาก Stripe"
                  />
                )
              )}
              <p>
                {amount
                  ? "กรุณาชำระเงินตามยอดที่กำหนด " + money(amount)
                  : "ตัวอย่างพร้อมเพย์ · ยังไม่ได้กำหนดยอดชำระ"}
              </p>
            </>
          )}
        {result && (
          <>
            <p>เลขอ้างอิง {result.id}</p>
            <div className="mq-note" role="status">
              {method === "card" && result.status === "expired"
                ? "หมดเวลาชำระเงิน"
                : messages[result.status]}
            </div>
            {result.status === "paid" && (
              <>
                <p>สมาชิกหมดอายุ {thaiDate(result.end ?? null)}</p>
                <Link
                  className="mq-button solid"
                  href={demo ? "/billing-preview?view=active" : "/dashboard"}
                >
                  กลับหน้าภาพรวม
                </Link>
              </>
            )}
          </>
        )}
        {error && (
          <div role="alert" className="mq-error">
            {error}
          </div>
        )}
        {(!result ||
          result.status === "failed" ||
          result.status === "expired") && (
          <>
            {(blocked || (extend && method === "card")) && (
              <p className="mq-note">
                {blocked || "เปลี่ยนไปใช้บัตรได้เมื่อสิ้นสุดรอบที่ชำระแล้ว"}
              </p>
            )}
            <button
              className="mq-button solid"
              disabled={
                busy ||
                (!demo &&
                  (!enabled ||
                    !amount ||
                    !!blocked ||
                    (!!extend && method === "card")))
              }
              onClick={() =>
                demo ? set({ id: "DEMO", status: "waiting" }) : begin()
              }
            >
              {busy
                ? "กำลังดำเนินการ…"
                : !enabled && !demo
                  ? "เร็ว ๆ นี้"
                  : method === "card"
                    ? "ไปชำระเงินผ่าน Stripe"
                    : result
                      ? "สร้าง QR Code ใหม่"
                      : "สร้าง QR Code พร้อมเพย์"}
            </button>
          </>
        )}
        <p className="mq-actions">
          <ShieldCheck size={17} /> ชำระเงินอย่างปลอดภัยผ่าน Stripe
        </p>
        <Link
          href={demo ? "/billing-preview?view=active" : "/settings/billing"}
        >
          สมาชิกและการชำระเงิน
        </Link>
      </section>
    </div>
  );
}
