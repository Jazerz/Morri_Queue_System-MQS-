import { benefits } from "@/lib/billing/plans";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { AdminsView, type AdminMember } from "@/components/admins-view";

export default async function AdminsPage() {
  const { db, isOwner, membership } = await requireAdmin();
  if (!isOwner) redirect("/");
  const { data, error } = await db.rpc("list_admin_members");
  if (error) throw new Error("ไม่สามารถโหลดรายชื่อแอดมินได้");
  const members = data as AdminMember[],
    cap = benefits(membership.plan);
  return (
    <>
      {cap.members && (
        <div className="mq-note mb-4">
          ผู้ใช้ที่เปิดใช้งาน {members.filter((m) => m.active).length} /{" "}
          {cap.members} คน รวมเจ้าของ
        </div>
      )}
      <AdminsView members={members} />
    </>
  );
}
