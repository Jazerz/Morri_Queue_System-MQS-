import { UsagePanel, type Usage } from "@/components/billing/usage";
import { redirect } from "next/navigation";
import { Frame, Heading } from "@/components/billing/frame";
import { MembershipView, type Payment } from "@/components/billing/membership";
import { AccessError, requireMember } from "@/lib/auth";
import { hasAccess } from "@/lib/billing/plans";
import { pages } from "@/lib/data";
import { sandbox } from "@/lib/billing/config";
import { signOut } from "@/app/actions";
export const dynamic = "force-dynamic";
export default async function Billing() {
  const {
    db,
    workspaceId,
    shop,
    isOwner,
    membership: m,
    checkedAt: now,
  } = await requireMember().catch((e) => {
    if (e instanceof AccessError) redirect("/login");
    throw e;
  });
  const usage =
    isOwner && m.plan !== "legacy" ? await db.rpc("plan_usage") : null;
  const history = isOwner
    ? await pages<Payment>((a, b) =>
        db
          .from("payments")
          .select(
            "created_at,paid_at,reference,plan,amount,method,status,receipt_url",
          )
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false })
          .order("reference")
          .range(a, b),
      )
    : [];
  return (
    <Frame account>
      <Heading title="สมาชิกและการชำระเงิน" subtitle={shop.name} />
      {usage?.data && (
        <UsagePanel plan={m.plan} usage={usage.data as Usage} />
      )}{" "}
      {usage?.error && <p role="alert">โหลดจำนวนกล้องและผู้ใช้ไม่ได้</p>}
      {isOwner ? (
        <MembershipView
          m={m}
          now={now}
          history={history}
          portal={!!sandbox() && !!m.stripe_subscription_id}
        />
      ) : (
        <div className="mq-note">
          {!hasAccess(m, now) && "สมาชิกของร้านหมดอายุแล้ว "}
          กรุณาติดต่อเจ้าของร้านเพื่อจัดการสมาชิก
        </div>
      )}
      <form action={signOut} className="mt-6 text-center">
        <button className="mq-button">ออกจากระบบ</button>
      </form>
    </Frame>
  );
}
