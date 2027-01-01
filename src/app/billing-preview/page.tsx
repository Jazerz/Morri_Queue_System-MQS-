import { notFound } from "next/navigation";
import Link from "next/link";
import { Frame, Heading } from "@/components/billing/frame";
import { Checkout } from "@/components/billing/checkout";
import { MembershipView } from "@/components/billing/membership";
import { demoMode, prices } from "@/lib/billing/config";
import { calendarEnd, day } from "@/lib/billing/plans";
export default async function Preview({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; view?: string }>;
}) {
  if (!demoMode()) notFound();
  const { view, plan } = await searchParams;
  const time = new Date().getTime(),
    start = time - (view === "expired" ? 40 : 8) * day;
  return (
    <Frame>
      <Heading
        title="ตัวอย่างระบบสมาชิก"
        subtitle="ข้อมูลจำลองสำหรับพัฒนาเท่านั้น"
      />
      <div className="mq-actions mb-6 justify-center">
        <Link href="/billing-preview">ชำระเงิน</Link>
        <Link href="?view=active">สมาชิกใช้งานอยู่</Link>
        <Link href="?view=expired">หมดอายุ</Link>
        <Link href="/register">สมัครสมาชิก</Link>
      </div>
      {view === "active" || view === "expired" ? (
        <MembershipView
          demo
          now={time}
          history={[]}
          m={{
            workspace_id: "demo",
            status: "active",
            plan: "monthly",
            starts_at: new Date(start).toISOString(),
            expires_at: new Date(calendarEnd(start, "monthly")).toISOString(),
            method: "promptpay",
            auto_renew: false,
            stripe_status: null,
            stripe_subscription_id: null,
            next_billing_at: null,
          }}
        />
      ) : (
        <Checkout
          key={plan}
          demo
          enabled={false}
          shop="ร้านตัวอย่าง"
          rates={prices()}
          time={time}
          plan={plan === "yearly" ? "yearly" : "monthly"}
        />
      )}
    </Frame>
  );
}
