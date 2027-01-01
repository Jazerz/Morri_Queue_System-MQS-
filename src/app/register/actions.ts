"use server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";
import { signupSchema } from "@/lib/billing/signup";
import { demoMode, origin, registrationEnabled } from "@/lib/billing/config";

export async function register(_: unknown, form: FormData) {
  const parsed = signupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      ok: false,
      message:
        "กรุณาตรวจชื่อร้าน ชื่อผู้สมัคร เบอร์โทรศัพท์ อีเมล และรหัสผ่านทั้งสองช่องให้ตรงตามเงื่อนไข",
    };
  if (demoMode())
    return {
      ok: true,
      message: "โหมดทดสอบ · จำลองการส่งอีเมลแล้ว ไม่มีการสร้างบัญชี",
    };
  if (!registrationEnabled())
    return { ok: false, message: "ยังไม่เปิดรับสมัครร้านใหม่" };
  const { shop, name, email, phone, password } = parsed.data;
  const sent = {
    ok: true,
    message:
      "หากสมัครได้ คุณจะได้รับลิงก์ยืนยันทางอีเมล กรุณาตรวจกล่องจดหมายและจดหมายขยะ หากเคยสมัครแล้วให้เข้าสู่ระบบด้วยบัญชีเดิม",
  };
  const limited = {
    ok: false,
    message: "มีคำขอมากเกินไป กรุณารอสักครู่แล้วลองใหม่",
  };
  try {
    const header = await headers();
    const ip =
      header.get("x-vercel-forwarded-for") ??
      header.get("x-real-ip") ??
      "local";
    const request = await supabaseAuthAdmin().rpc("request_trial", {
      p_email: email,
      p_phone: phone,
      p_name: name,
      p_shop: shop,
      p_source: createHash("sha256").update(ip).digest("hex"),
    });
    if (request.error?.message.includes("RATE_LIMIT")) return limited;
    if (request.error) throw request.error;
    if (!request.data) return sent;
    // Use a stateless client so a signup never replaces the current session.
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { error, data } = await db.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: origin() + "/auth/confirm",
        data: { mqs_request: request.data },
      },
    });
    if (error?.status === 429) return limited;
    if (error?.code === "user_already_exists") return sent;
    if (error || data.session) throw new Error();
    return sent;
  } catch {
    return {
      ok: false,
      message: "สมัครไม่สำเร็จ กรุณาตรวจข้อมูลหรือลองอีกครั้งภายหลัง",
    };
  }
}
