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
  const { db } = await requireOwner().catch((error) => {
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
  const data = await loadReport(db, filters);
  return <FinancialView filters={filters} data={data} />;
}
