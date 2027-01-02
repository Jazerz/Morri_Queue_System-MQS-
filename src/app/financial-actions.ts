"use server";
import { benefits } from "@/lib/billing/plans";
import { revalidatePath } from "next/cache";
import { AccessError, requireOwner } from "@/lib/auth";
import { mutation } from "@/lib/financial/validation";
import type { ActionResult } from "@/lib/types";

export async function saveFinancial(input: unknown): Promise<ActionResult> {
  try {
    const { db, membership } = await requireOwner();
    const parsed = mutation.safeParse(input);
    if (!parsed.success)
      return {
        ok: false,
        error: "กรุณาตรวจสอบข้อมูล วันที่ และจำนวนเงินอีกครั้ง",
      };
    const change = parsed.data;
    if (change.table === "lost_demands" && !benefits(membership.plan).advanced)
      return { ok: false, error: "รายงานโอกาสเช่าที่พลาดไปสำหรับ Max" };
    const table = db.from(change.table);
    const query =
      change.mode === "create"
        ? table.insert({ id: change.id, ...change.values })
        : table
            .update(
              change.mode === "void"
                ? { voided_at: new Date().toISOString() }
                : change.values,
            )
            .eq("id", change.id);
    const { error } = await query.select("id").single();
    if (error)
      return {
        ok: false,
        error:
          error.code === "23505"
            ? "มีรายการนี้แล้ว กรุณาตรวจสอบก่อนบันทึกซ้ำ"
            : error.message.includes("INVALID_CATEGORY")
              ? "กรุณาเลือกหมวดหมู่ที่เปิดใช้งาน"
              : "บันทึกไม่สำเร็จ กรุณาโหลดข้อมูลล่าสุดแล้วลองใหม่",
      };
    revalidatePath("/financial");
    return { ok: true, id: change.id };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof AccessError
          ? "เฉพาะแอดมินหลักที่เข้าสู่ระบบเท่านั้น"
          : "เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่",
    };
  }
}
