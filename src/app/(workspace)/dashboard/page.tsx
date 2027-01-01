import { requireAdmin } from "@/lib/auth";
import { DashboardView } from "@/components/dashboard-view";
import { thaiDate, titles } from "@/lib/billing/plans";
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { membership, shop } = await requireAdmin();
  return (
    <>
      {membership.expires_at && (
        <p className="mb-4">
          {(await searchParams).welcome === "1" && "ยินดีต้อนรับ "} {shop.name}{" "}
          · {titles[membership.plan]} ถึง {thaiDate(membership.expires_at)}
        </p>
      )}
      <DashboardView />
    </>
  );
}
