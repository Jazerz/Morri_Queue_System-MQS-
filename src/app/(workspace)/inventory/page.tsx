import Link from "next/link";
import { benefits } from "@/lib/billing/plans";
import { requireAdmin } from "@/lib/auth";
import { getCatalog } from "@/lib/data";
import { CatalogView } from "@/components/catalog-view";
export default async function InventoryPage() {
  const { db, membership } = await requireAdmin();
  const catalog = await getCatalog(db),
    cap = benefits(membership.plan),
    count = catalog.units.filter((u) => u.active).length;
  return (
    <>
      {cap.cameras && (
        <div className="mq-note mb-4">
          กล้องที่เปิดใช้งาน {count} / {cap.cameras} ตัว{" "}
          {!cap.advanced && count >= 8 && (
            <Link className="underline" href="/pricing">
              เพิ่มได้ถึง 50 ตัวด้วย Max
            </Link>
          )}
        </div>
      )}
      <CatalogView catalog={catalog} />
    </>
  );
}
