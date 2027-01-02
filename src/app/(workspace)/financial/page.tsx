import { benefits } from "@/lib/billing/plans";
import { redirect } from "next/navigation";
import { FinancialView } from "@/components/financial/view";
import { AccessError, requireOwner } from "@/lib/auth";
import { todayBangkok } from "@/lib/dates";
import { selection, type Query } from "@/lib/financial/date-range";
import { loadReport } from "@/lib/financial/data";

export default async function FinancialPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const { db, membership } = await requireOwner().catch((error) => {
    if (error instanceof AccessError)
      redirect(
        error.status === 402
          ? "/settings/billing"
          : error.status === 403
            ? "/"
            : error.status === 503
              ? "/setup"
              : "/login",
      );
    throw error;
  });
  const filters = selection(await searchParams, todayBangkok());
  const advanced = benefits(membership.plan).advanced;
  if (!advanced && (filters.tab === "cameras" || filters.tab === "demand"))
    redirect("/financial");
  const data = await loadReport(db, filters, advanced);
  return <FinancialView advanced={advanced} filters={filters} data={data} />;
}
