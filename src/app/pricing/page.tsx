import Link from "next/link";
import {
  ArrowRight,
  ShieldCheck,
  QrCode,
  CreditCard,
  Check,
  Plus,
} from "lucide-react";
import { Frame, Heading } from "@/components/billing/frame";
import { prices, sandbox } from "@/lib/billing/config";
import { money, saving, titles } from "@/lib/billing/plans";
export const dynamic = "force-dynamic";
const faq = [
  [
    "ทดลองใช้ฟรีต้องใช้บัตรเครดิตหรือไม่?",
    "ไม่ต้องใช้บัตรเครดิต เพียงสมัครและยืนยันอีเมลเพื่อเปิดพื้นที่ทำงานของร้าน",
  ],
  [
    "ครบ 15 วันแล้วจะถูกหักเงินไหม?",
    "ไม่มีการหักเงินอัตโนมัติ คุณเลือกซื้อแพ็กเกจเองได้เมื่อพร้อม",
  ],
  [
    "ถ้าสมาชิกหมดอายุ ข้อมูลการจองจะหายไหม?",
    "ข้อมูลของร้านยังอยู่ คุณจะกลับมาจัดการคิวได้อีกครั้งเมื่อต่ออายุสมาชิก",
  ],
  [
    "สามารถเปลี่ยนแพ็กเกจได้หรือไม่?",
    "เจ้าของร้านเลือกแพ็กเกจใหม่ได้เมื่อสิ้นสุดรอบเดิม หากผูกบัตรไว้ ให้ยกเลิกการต่ออายุอัตโนมัติก่อน",
  ],
  [
    "สามารถชำระเงินด้วยช่องทางใดได้บ้าง?",
    "เมื่อเปิดให้บริการ จะชำระได้ด้วยพร้อมเพย์หรือบัตรเครดิตและเดบิตผ่าน Stripe",
  ],
  [
    "ต่ออายุด้วยพร้อมเพย์ได้อย่างไร?",
    "เลือกแพ็กเกจแล้วสแกน QR Code ด้วยแอปธนาคารใหม่ในแต่ละรอบ ระบบจะไม่หักเงินอัตโนมัติ",
  ],
  [
    "สามารถยกเลิกการต่ออายุอัตโนมัติได้หรือไม่?",
    "ได้ เจ้าของร้านจัดการได้จากหน้าสมาชิกและการชำระเงิน และยังใช้บริการได้จนสิ้นสุดรอบที่ชำระแล้ว",
  ],
];
const plans = [
  ["trial", "FREE TRIAL", "วัน", "ไม่ต้องผูกบัตรเครดิต"],
  ["monthly", "MONTHLY", "เดือน", "ชำระค่าบริการทุกเดือน"],
  ["yearly", "ANNUAL", "ปี", "ชำระค่าบริการปีละครั้ง"],
] as const;
export default function Pricing() {
  const rates = prices(),
    discount = saving(rates);
  return (
    <Frame>
      <Heading
        title="เลือกแพ็กเกจสำหรับร้านของคุณ"
        subtitle="ทดลองใช้งานฟรี 15 วัน โดยไม่ต้องผูกบัตรเครดิต"
      />
      <section className="mq-plans" aria-label="แพ็กเกจสมาชิก">
        {plans.map(([plan, en, unit, desc]) => {
          const trial = plan === "trial",
            amount = trial ? null : rates[plan];
          return (
            <article
              className={"mq-card " + (trial ? "mq-trial" : "")}
              key={plan}
            >
              <div className="mq-label" lang="en">
                {en}
              </div>
              <h2>{titles[plan]}</h2>
              <div className="mq-term">
                {amount ? money(amount).split(" ")[0] : trial ? 15 : 1}{" "}
                <small>
                  {amount ? "บาท / " : ""}
                  {unit}
                </small>
              </div>
              <p>{desc}</p>
              {plan === "yearly" && amount && (
                <p>
                  เฉลี่ย {money(Math.round(amount / 12))} / เดือน{" "}
                  {discount > 0 && (
                    <strong>ประหยัด {money(discount)} ต่อปี</strong>
                  )}
                </p>
              )}
              <ul>
                {[
                  "ใช้งานฟีเจอร์หลักได้ครบ",
                  ...(trial
                    ? ["เริ่มหลังยืนยันอีเมล", "ไม่มีการเรียกเก็บเงินอัตโนมัติ"]
                    : ["เลือกต่ออายุอัตโนมัติได้", "รองรับพร้อมเพย์และบัตร"]),
                ].map((f) => (
                  <li key={f}>
                    <Check size={16} />
                    {f}
                  </li>
                ))}
              </ul>
              {trial ? (
                <Link className="mq-button solid" href="/register">
                  ทดลองใช้ฟรี 15 วัน <ArrowRight size={16} />
                </Link>
              ) : amount && sandbox() ? (
                <Link className="mq-button" href={"/checkout?plan=" + plan}>
                  เลือกแพ็กเกจ{titles[plan]}
                </Link>
              ) : (
                <button disabled className="mq-button">
                  เร็ว ๆ นี้
                </button>
              )}
            </article>
          );
        })}
      </section>
      <div className="mq-pay">
        <span>
          <ShieldCheck size={16} />
          ชำระเงินอย่างปลอดภัยผ่าน <b>Stripe</b>
        </span>
        <span>
          <QrCode size={15} />
          PromptPay
        </span>
        <span>
          <CreditCard size={16} />
          บัตรเครดิต / เดบิต
        </span>
      </div>
      <section className="mq-faq">
        <h2>คำถามที่พบบ่อย</h2>
        {faq.map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus size={18} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </Frame>
  );
}
