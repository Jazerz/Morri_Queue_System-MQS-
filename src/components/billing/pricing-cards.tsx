"use client";
import { useState } from "react";
import Link from "next/link";
import { Check, ArrowRight } from "lucide-react";
import {
  limits,
  cyclePlan,
  money,
  saving,
  titles,
  type Prices,
} from "@/lib/billing/plans";
const tiers = [
  {
    id: "trial",
    name: "ทดลองใช้ฟรี",
    label: "FREE TRIAL",
    intro: "ลองจัดการคิวจริงของร้าน",
    features: [
      "ใช้ทุกฟีเจอร์ของ Max",
      "เพิ่มกล้องได้ " + limits.max.cameras + " ตัว",
      "เริ่มหลังยืนยันอีเมล",
      "ไม่ต้องผูกบัตรเครดิต",
      "ครบกำหนดไม่หักเงิน",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    label: "PRO",
    intro: "สำหรับเจ้าของร้านและผู้ช่วย",
    features: [
      "รับจองไม่จำกัด พร้อมตรวจคิวซ้อน",
      "จัดการส่งมอบและรับคืนกล้อง",
      "สรุปรายรับ รายจ่าย และกำไรของร้าน",
      "กดอัปเดตสถานะ EMS ทั้งขาไปและขากลับ",
    ],
  },
  {
    id: "max",
    name: "Max",
    label: "MAX",
    intro: "สำหรับร้านที่มีทีมและต้องการขยายสต็อก",
    features: [
      "ทุกฟีเจอร์ของ Pro",
      "วิเคราะห์กำไรรายกล้อง",
      "ดูรุ่นที่ลูกค้าถามหาแต่คิวเต็ม",
      "ติดตาม EMS อัตโนมัติ",
      "แจ้งเตือนในแอปเมื่อพัสดุถึง ส่งคืนช้า หรือเสี่ยงกระทบคิวถัดไป",
    ],
  },
] as const;
export function PricingCards({
  rates,
  enabled,
}: {
  rates: Prices;
  enabled: boolean;
}) {
  const [annual, setAnnual] = useState(false);
  return (
    <>
      <div className="mq-cycle" role="group" aria-label="รอบชำระเงิน">
        {[false, true].map((year) => (
          <button
            type="button"
            key={String(year)}
            aria-pressed={annual === year}
            onClick={() => setAnnual(year)}
          >
            {year ? "รายปี" : "รายเดือน"}
          </button>
        ))}
      </div>
      <section
        className="mq-plans"
        aria-label="แพ็กเกจสมาชิก"
        aria-live="polite"
      >
        {tiers.map(({ id, label, name, intro, features }) => {
          const trial = id === "trial",
            plan = cyclePlan(id === "max", annual),
            amount = trial ? null : rates[plan],
            discount = annual ? saving(rates, plan) : 0;
          const quota = trial ? limits.max : limits[id];
          return (
            <article
              className={"mq-card " + (trial ? "mq-trial" : "")}
              key={id}
            >
              <div className="mq-label" lang="en">
                {trial ? label : annual ? "YEARLY" : "MONTHLY"}
              </div>
              <h2>{name}</h2>
              <p>{intro}</p>
              <div className="mq-term">
                {trial ? (
                  <>
                    15 <small>วัน</small>
                  </>
                ) : amount ? (
                  <>
                    {money(amount).split(" ")[0]}{" "}
                    <small>บาท / {annual ? "ปี" : "เดือน"}</small>
                  </>
                ) : (
                  <>
                    <small>กล้อง</small> {quota.cameras} <small>ตัว</small>
                  </>
                )}
              </div>
              {!trial && (
                <p>
                  {annual ? "ชำระปีละครั้ง" : "ชำระทุกเดือน"}
                  {annual && amount ? (
                    <>
                      {" "}
                      · เฉลี่ย {money(Math.round(amount / 12))} / เดือน{" "}
                      {discount > 0 && (
                        <strong>ประหยัด {money(discount)} ต่อปี</strong>
                      )}
                    </>
                  ) : null}
                </p>
              )}
              <ul>
                {!trial && (
                  <li>
                    <Check size={16} />
                    <b>
                      {amount ? "กล้อง " + quota.cameras + " ตัว · " : ""}ผู้ใช้{" "}
                      {quota.members} คนรวมเจ้าของ
                    </b>
                  </li>
                )}
                {features.map((f) => (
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
              ) : amount && enabled ? (
                <Link className="mq-button" href={"/checkout?plan=" + plan}>
                  เลือก {titles[plan]}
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
      <p className="mq-counting">
        นับเฉพาะกล้องรายตัวและผู้ใช้ที่เปิดใช้งานในร้าน ไม่จำกัดจำนวนรุ่นกล้อง
      </p>
    </>
  );
}
