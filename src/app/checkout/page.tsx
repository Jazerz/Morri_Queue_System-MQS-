import { redirect } from "next/navigation";
import { Frame, Heading } from "@/components/billing/frame";
import { Checkout } from "@/components/billing/checkout";
import { requireBillingOwner, AccessError } from "@/lib/auth";
import { prices, sandbox } from "@/lib/billing/config";
import { hasAccess, openCard, type Method } from "@/lib/billing/plans";
import { z } from "zod";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; order?: string }>;
}) {
  const { plan, order } = await searchParams;
  if (plan !== "monthly" && plan !== "yearly") redirect("/pricing");
  const {
    shop,
    membership: m,
    checkedAt: time,
  } = await requireBillingOwner().catch((e) => {
    if (e instanceof AccessError)
      redirect(
        e.status === 403 ? "/settings/billing" : "/login?checkout=" + plan,
      );
    throw e;
  });
  const rates = prices();
  let orderMethod: Method | undefined;
  if (order) {
    if (!sandbox() || !z.uuid().safeParse(order).success)
      redirect("/settings/billing");
    const { data } = await supabaseAuthAdmin()
      .from("billing_orders")
      .select("amount,method")
      .eq("id", order)
      .eq("workspace_id", m.workspace_id)
      .eq("plan", plan)
      .single();
    if (!data || (data.method !== "card" && data.method !== "promptpay"))
      redirect("/settings/billing");
    orderMethod = data.method;
    rates[plan] = data.amount;
  }
  const paid = hasAccess(m, time) && m.plan !== "trial";
  const blocked =
    m.plan === "legacy"
      ? "ร้านเดิมใช้งานได้โดยไม่ต้องชำระเงิน"
      : openCard(m)
        ? "มีรายการสมัครผ่านบัตรอยู่แล้ว กรุณาจัดการผ่านหน้าสมาชิก"
        : paid && plan !== m.plan
          ? "เปลี่ยนแพ็กเกจได้เมื่อสิ้นสุดรอบปัจจุบัน"
          : undefined;
  return (
    <Frame account>
      <Heading title="ชำระค่าสมาชิก" subtitle="ตรวจสอบรายละเอียดก่อนชำระเงิน" />
      <Checkout
        key={plan + (order ?? "")}
        plan={plan}
        shop={shop.name}
        time={time}
        enabled={!!sandbox()}
        rates={rates}
        blocked={blocked}
        extend={paid && m.expires_at ? Date.parse(m.expires_at) : undefined}
        order={order}
        orderMethod={orderMethod}
      />
    </Frame>
  );
}
