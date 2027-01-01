import "server-only";
import { cache } from "react";
import { hasAccess, type Membership } from "./billing/plans";
import { configured, supabaseServer } from "./supabase/server";
export class AccessError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const requireMember = cache(async function requireMember() {
  if (!configured()) throw new AccessError(503, "ยังไม่ได้เชื่อมต่อฐานข้อมูล");
  const db = await supabaseServer();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user) throw new AccessError(401, "กรุณาเข้าสู่ระบบ");
  const { data: member, error: memberError } = await db
    .from("admin_members")
    .select("display_name,active,role,workspace_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (memberError || !member?.active)
    throw new AccessError(403, "บัญชีนี้ไม่มีสิทธิ์แอดมิน หรือถูกปิดใช้งาน");
  const workspaceId = member.workspace_id as string;
  const [shop, subscription] = await Promise.all([
    db
      .from("workspaces")
      .select("name,return_address")
      .eq("id", workspaceId)
      .single(),
    db
      .from("subscriptions")
      .select("*")
      .eq("workspace_id", workspaceId)
      .single(),
  ]);
  if (!shop.data || !subscription.data)
    throw new AccessError(503, "โหลดข้อมูลสมาชิกไม่ได้");
  return {
    db,
    user,
    checkedAt: Date.now(),
    workspaceId,
    shop: shop.data as { name: string; return_address: string },
    membership: subscription.data as Membership,
    displayName: member.display_name as string,
    isOwner: member.role === "owner",
  };
});

export async function requireBillingOwner() {
  const ctx = await requireMember();
  if (!ctx.isOwner)
    throw new AccessError(
      403,
      "เฉพาะเจ้าของร้านเท่านั้นที่จัดการการชำระเงินได้",
    );
  return ctx;
}
export async function requireAdmin() {
  const ctx = await requireMember();
  if (!hasAccess(ctx.membership, Date.now()))
    throw new AccessError(
      402,
      "สมาชิกของคุณหมดอายุแล้ว กรุณาต่ออายุเพื่อใช้งานต่อ",
    );
  return ctx;
}

export async function requireOwner() {
  const context = await requireAdmin();
  if (!context.isOwner)
    throw new AccessError(403, "เฉพาะแอดมินหลักเท่านั้นที่จัดการสิทธิ์ได้");
  return context;
}
