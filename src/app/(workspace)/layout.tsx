import { redirect } from "next/navigation";
import { requireAdmin, AccessError } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { benefits, reminder } from "@/lib/billing/plans";
export const dynamic = "force-dynamic";
export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let name = "";
  let advanced = false;
  let isOwner = false;
  let note = "",
    expires: string | null = null;
  try {
    const admin = await requireAdmin();
    name = admin.displayName;
    advanced = benefits(admin.membership.plan).advanced;
    isOwner = admin.isOwner;
    note = reminder(admin.membership, admin.checkedAt);
    expires = admin.membership.expires_at;
  } catch (e) {
    if (e instanceof AccessError) {
      if (e.status === 503) redirect("/setup");
      if (e.status === 402) redirect("/settings/billing");
      redirect(e.status === 403 ? "/login?denied=1" : "/login");
    }
    throw e;
  }
  return (
    <Shell
      advanced={advanced}
      name={name}
      isOwner={isOwner}
      note={note}
      expires={expires}
    >
      {children}
    </Shell>
  );
}
