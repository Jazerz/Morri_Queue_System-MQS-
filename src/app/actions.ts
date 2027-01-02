"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireMember, AccessError } from "@/lib/auth";
import { hasAccess, isPaid } from "@/lib/billing/plans";
import { activate } from "@/lib/billing/signup";
import {
  CAMERA_IMAGE_BUCKET,
  cameraImageError,
  hasCameraImageSignature,
} from "@/lib/camera-images";
import { supabaseServer, configured } from "@/lib/supabase/server";
import { bookingSchema, priceSchema } from "@/lib/validation";
import { getBooking } from "@/lib/data";
import type { ActionResult } from "@/lib/types";

function failure(error: unknown): ActionResult {
  if (error instanceof AccessError) return { ok: false, error: error.message };
  const e = error as { code?: string; message?: string };
  if (e.message?.includes("CAMERA_LIMIT"))
    return {
      ok: false,
      error:
        "ใช้สิทธิ์กล้องครบแล้วหรือมีรายการเปลี่ยนแพ็กเกจค้างอยู่ กรุณาปิดกล้องที่ไม่ได้ใช้หรือตรวจสอบหน้าสมาชิก",
    };
  if (e.code === "23P01")
    return {
      ok: false,
      code: "conflict",
      error:
        "กล้องมีคิวทับซ้อนหรือยังไม่ถึงเวลาคืน กรุณาโหลดข้อมูลล่าสุดและตรวจวันกับเวลานัด (คิวต่อในวันคืนต้องระบุเวลาทั้งสองคิว)",
    };
  if (e.code === "40001" || e.message?.includes("STALE_VERSION"))
    return {
      ok: false,
      code: "stale",
      error: "มีแอดมินแก้ไขคิวนี้แล้ว กรุณาโหลดคิวล่าสุดก่อนแก้ไข",
    };
  if (e.code === "23505")
    return { ok: false, error: "ข้อมูลซ้ำกับรายการที่มีอยู่แล้ว" };
  if (e.message?.includes("INACTIVE"))
    return { ok: false, error: "มีรายการที่ถูกปิดใช้งาน กรุณาเลือกใหม่" };
  return { ok: false, error: "บันทึกไม่สำเร็จ กรุณาตรวจข้อมูลและลองอีกครั้ง" };
}
export async function signIn(
  _previous: ActionResult | undefined,
  form: FormData,
): Promise<ActionResult> {
  if (!configured()) return { ok: false, error: "ยังไม่ได้ตั้งค่า Supabase" };
  const parsed = z
    .object({ email: z.email(), password: z.string().min(1) })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success)
    return { ok: false, error: "กรุณากรอกอีเมลและรหัสผ่านให้ถูกต้อง" };
  const db = await supabaseServer();
  const { error } = await db.auth.signInWithPassword(parsed.data);
  if (error)
    return {
      ok: false,
      error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือไม่สามารถเชื่อมต่อได้",
    };
  let next = "/";
  try {
    const member = await requireMember();
    if (!hasAccess(member.membership, Date.now())) next = "/settings/billing";
    const checkout = form.get("checkout");
    if (member.isOwner && isPaid(checkout)) next = "/checkout?plan=" + checkout;
  } catch {
    if (await activate(db)) redirect("/dashboard?welcome=1");
    await db.auth.signOut();
    return { ok: false, error: "บัญชีนี้ไม่ได้รับสิทธิ์แอดมิน" };
  }
  redirect(next);
}
export async function signOut() {
  if (configured()) {
    const db = await supabaseServer();
    await db.auth.signOut();
  }
  redirect("/login");
}
export async function saveBooking(input: unknown): Promise<ActionResult> {
  try {
    const { db } = await requireAdmin();
    const parsed = bookingSchema.safeParse(input);
    if (!parsed.success)
      return { ok: false, error: parsed.error.issues[0].message };
    const { data, error } = await db.rpc(
      parsed.data.shipments?.length
        ? "save_booking_with_shipments"
        : "save_booking",
      {
        payload: parsed.data,
      },
    );
    if (error) throw error;
    revalidatePath("/", "layout");
    return { ok: true, id: data as string };
  } catch (e) {
    return failure(e);
  }
}
export async function changeStatus(
  id: string,
  version: number,
  status: string,
): Promise<ActionResult> {
  try {
    const { db } = await requireAdmin();
    const parsed = z
      .object({
        id: z.uuid(),
        version: z.number().int().positive(),
        status: z.enum(["booked", "dispatched", "returned", "cancelled"]),
      })
      .parse({ id, version, status });
    const { error } = await db.rpc("set_booking_status", {
      booking_id: parsed.id,
      expected_version: parsed.version,
      new_status: parsed.status,
    });
    if (error) throw error;
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
export async function saveBookingNotes(
  id: string,
  version: number,
  notes = "",
): Promise<ActionResult> {
  try {
    const { db } = await requireAdmin();
    const parsed = z
      .object({
        id: z.uuid(),
        version: z.number().int().positive(),
        notes: z.string().max(4000, "หมายเหตุยาวได้ไม่เกิน 4,000 ตัวอักษร"),
      })
      .safeParse({ id, version, notes });
    if (!parsed.success)
      return { ok: false, error: parsed.error.issues[0].message };
    // Fetch the complete queue server-side: calendar results may contain only
    // cameras in the visible range. Keep every camera and gadget when saving.
    const booking = await getBooking(db, parsed.data.id);
    if (booking.version !== parsed.data.version)
      return failure({ code: "40001" });
    const { error } = await db.rpc("save_booking", {
      payload: {
        id: booking.id,
        expected_version: parsed.data.version,
        customer_name: booking.customer_name,
        phone: booking.phone,
        address: booking.address,
        notes: parsed.data.notes,
        start_date: booking.start_date,
        end_date: booking.end_date,
        delivery_method_id: booking.delivery_method_id,
        appointment_time: booking.appointment_time ?? null,
        return_appointment_time: booking.return_appointment_time ?? null,
        status: booking.status,
        cameras: booking.booking_cameras.map((camera) => ({
          unit_id: camera.unit_id,
          price: camera.price,
        })),
        gadgets: booking.booking_gadgets.map((gadget) => ({
          gadget_id: gadget.gadget_id,
          quantity: gadget.quantity,
        })),
      },
    });
    if (error) throw error;
    revalidatePath("/", "layout");
    return { ok: true, id: booking.id };
  } catch (error) {
    return failure(error);
  }
}
const name = z.string().trim().min(1).max(120),
  active = z.boolean();
const schemas = {
  camera_models: z.object({ name, active }),
  camera_units: z.object({
    model_id: z.uuid(),
    code: z.string().trim().min(1).max(40),
    number: z.string().trim().min(1).max(40),
    color: z.string().trim().min(1).max(60),
    active,
  }),
  rental_rates: z.object({
    model_id: z.uuid(),
    days: z.number().int().min(1).max(3660),
    price: priceSchema,
  }),
  gadgets: z.object({ name, active }),
  delivery_methods: z.object({
    name,
    active,
    days_before: z.number().int().min(0).max(365),
    days_after: z.number().int().min(0).max(365),
    requires_address: z.boolean(),
  }),
};
export async function saveCatalog(
  table: string,
  id: string | undefined,
  input: unknown,
  imageForm?: FormData,
): Promise<ActionResult> {
  try {
    const { db, workspaceId } = await requireAdmin();
    if (!Object.hasOwn(schemas, table))
      return { ok: false, error: "ประเภทข้อมูลไม่ถูกต้อง" };
    const data = schemas[table as keyof typeof schemas].safeParse(input);
    if (!data.success)
      return { ok: false, error: "กรุณาตรวจข้อมูลให้ครบและถูกต้อง" };
    if (id && !z.uuid().safeParse(id).success)
      return { ok: false, error: "รหัสไม่ถูกต้อง" };
    const record: Record<string, unknown> = data.data;
    const images = db.storage.from(CAMERA_IMAGE_BUCKET);
    let previousImage: string | null = null;
    let uploadedImage: string | undefined;
    if (imageForm !== undefined) {
      const file = imageForm instanceof FormData && imageForm.get("image");
      if (table !== "camera_models" || !(file instanceof File))
        return { ok: false, error: "ไฟล์รูปภาพไม่ถูกต้อง" };
      const imageError = cameraImageError(file);
      if (imageError) return { ok: false, error: imageError };
      if (!(await hasCameraImageSignature(file)))
        return { ok: false, error: "ไฟล์รูปภาพไม่ถูกต้อง" };

      if (id) {
        const { data: model, error } = await db
          .from("camera_models")
          .select("image_path")
          .eq("id", id)
          .single();
        if (error) throw error;
        previousImage = model.image_path;
      }

      const path = workspaceId + "_" + randomUUID();
      const { error } = await images.upload(path, file, {
        contentType: file.type,
      });
      if (error)
        return { ok: false, error: "อัปโหลดรูปภาพไม่สำเร็จ กรุณาลองใหม่" };
      uploadedImage = path;
      record.image_path = path;
    }

    let q = id
      ? db.from(table).update(record).eq("id", id)
      : db.from(table).insert(record);
    // Only replace the image we read so concurrent edits cannot orphan a photo.
    if (id && uploadedImage)
      q = previousImage
        ? q.eq("image_path", previousImage)
        : q.is("image_path", null);
    const { error } = await q.select("id").single();
    if (error) {
      if (uploadedImage) {
        await images.remove([uploadedImage]);
        if (id && error.code === "PGRST116")
          return {
            ok: false,
            error: "ข้อมูลรุ่นกล้องมีการเปลี่ยนแปลง กรุณาโหลดข้อมูลล่าสุด",
          };
      }
      throw error;
    }
    if (previousImage) await images.remove([previousImage]);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
