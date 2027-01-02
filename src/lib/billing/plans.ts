export const titles = {
  trial: "ทดลองใช้ Max",
  monthly: "Pro รายเดือน",
  yearly: "Pro รายปี",
  max_monthly: "Max รายเดือน",
  max_yearly: "Max รายปี",
  legacy: "สมาชิกเดิม",
};
// Keep existing checkout links and Stripe metadata valid for Pro.
export const paidPlans = [
  "monthly",
  "yearly",
  "max_monthly",
  "max_yearly",
] as const;
export type Paid = (typeof paidPlans)[number];
export function isPaid(value: unknown): value is Paid {
  return paidPlans.some((code) => code === value);
}
export const monthly = (plan: Paid) =>
  plan === "monthly" || plan === "max_monthly";
export const limits = {
  pro: { cameras: 10, members: 2, advanced: false },
  max: { cameras: 50, members: 8, advanced: true },
  legacy: { cameras: null, members: null, advanced: true },
} as const;
export function benefits(plan: keyof typeof titles) {
  if (plan === "legacy") return limits.legacy;
  return plan === "trial" || plan === "max_monthly" || plan === "max_yearly"
    ? limits.max
    : limits.pro;
}
export const cyclePlan = (max: boolean, annual: boolean): Paid =>
  max ? (annual ? "max_yearly" : "max_monthly") : annual ? "yearly" : "monthly";

export type Method = "promptpay" | "card";
export type Prices = Record<Paid, number | null>;
export const methods = { promptpay: "พร้อมเพย์", card: "บัตรเครดิต / เดบิต" };
export const day = 86400000;
export type Membership = {
  workspace_id: string;
  plan: keyof typeof titles;
  status:
    "legacy" | "active" | "trialing" | "past_due" | "expired" | "canceled";
  starts_at: string;
  expires_at: string | null;
  method: Method | null;
  auto_renew: boolean;
  stripe_subscription_id: string | null;
  stripe_status: string | null;
  next_billing_at: string | null;
};
export const openCard = (m: Membership) =>
  !!m.stripe_subscription_id &&
  !["canceled", "incomplete_expired"].includes(m.stripe_status ?? "");
export const hasAccess = (m: Membership, time: number) =>
  m.status === "legacy" ||
  (m.status !== "expired" && !!m.expires_at && Date.parse(m.expires_at) > time);
export const remaining = (m: Membership, time: number) =>
  m.expires_at
    ? Math.max(0, Math.ceil((Date.parse(m.expires_at) - time) / day))
    : null;
export function reminder(m: Membership, time: number) {
  const n = remaining(m, time);
  if (!hasAccess(m, time))
    return "สมาชิกของคุณหมดอายุแล้ว กรุณาต่ออายุเพื่อใช้งานต่อ";
  if (m.status === "past_due")
    return "ชำระเงินไม่สำเร็จ กรุณาตรวจสอบวิธีชำระเงิน";
  if (m.plan === "trial")
    return "คุณกำลังทดลองใช้งานฟรี เหลืออีก " + n + " วัน";
  if (n !== null && n <= 7)
    return (
      (m.auto_renew
        ? "ระบบจะต่ออายุอัตโนมัติในอีก "
        : "สมาชิกของคุณจะหมดอายุในอีก ") +
      n +
      " วัน"
    );
  return "";
}
export const thaiDate = (v: string | number | null) =>
  v === null
    ? "—"
    : new Intl.DateTimeFormat("th-TH", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Bangkok",
      }).format(new Date(v));
export const money = (value: number | null) =>
  value === null
    ? "ยังไม่กำหนด"
    : (value / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 }) +
      " บาท";
export function saving(p: Prices, plan: Paid) {
  const max = benefits(plan).advanced;
  const month = p[cyclePlan(max, false)],
    year = p[cyclePlan(max, true)];
  return month && year ? Math.max(0, 12 * month - year) : 0;
}
// Thailand has a fixed UTC+7 offset. Clamp month-end as PostgreSQL does.
export function calendarEnd(start: number, plan: Paid) {
  const offset = 7 * 3600000;
  const d = new Date(start + offset),
    date = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + (monthly(plan) ? 1 : 12), 1);
  d.setUTCDate(
    Math.min(
      date,
      new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  return d.getTime() - offset;
}
