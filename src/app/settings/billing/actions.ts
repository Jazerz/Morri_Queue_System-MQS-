"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBillingOwner } from "@/lib/auth";
export async function reduceUsage(units: unknown, staff: unknown) {
  const parsed = z
    .object({
      units: z.array(z.uuid()).max(50),
      staff: z.array(z.uuid()).max(8),
    })
    .safeParse({ units, staff });
  if (!parsed.success) return "รายการไม่ถูกต้อง";
  try {
    const { db } = await requireBillingOwner();
    const { error } = await db.rpc("plan_usage", {
      disable_cameras: parsed.data.units,
      disable_members: parsed.data.staff,
    });
    if (error) throw error;
    revalidatePath("/", "layout");
    return "";
  } catch {
    return "ไม่สามารถปิดรายการได้ กรุณาโหลดข้อมูลใหม่";
  }
}
