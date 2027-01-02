import { PricingCards } from "@/components/billing/pricing-cards";
import { ShieldCheck, QrCode, CreditCard, Plus } from "lucide-react";
import { Frame, Heading } from "@/components/billing/frame";
import { prices, sandbox } from "@/lib/billing/config";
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
    "เจ้าของร้านเปลี่ยนแพ็กเกจได้เมื่อสิ้นรอบ หากผูกบัตรไว้ให้ยกเลิกการต่ออายุอัตโนมัติก่อน เมื่อลดเป็น Pro ให้เลือกปิดกล้องและผู้ใช้ส่วนเกินในหน้าสมาชิก โดยยังเก็บประวัติเดิมไว้",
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
export default function Pricing() {
  return (
    <Frame>
      <Heading
        title="เลือกแพ็กเกจสำหรับร้านของคุณ"
        subtitle="ทดลองใช้ Max ฟรี 15 วัน โดยไม่ต้องผูกบัตรเครดิต"
      />
      <PricingCards rates={prices()} enabled={!!sandbox()} />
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
