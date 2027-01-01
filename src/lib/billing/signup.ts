import "server-only";
import { z } from "zod";
import { registrationEnabled } from "./config";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
export const signupSchema = z
  .object({
    shop: z.string().trim().min(2).max(120),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    phone: z
      .string()
      .transform((v) => v.replace(/[ ()-]/g, "").replace(/^\+66/, "0"))
      .pipe(z.string().regex(/^0[2-9]\d{7,8}$/)),
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/\p{L}/u)
      .regex(/[0-9]/)
      .regex(/[^\p{L}\p{N}\s]/u),
    confirm: z.string(),
    accepted: z.literal("on"),
  })
  .refine((v) => v.password === v.confirm);
export async function activate(db: SupabaseClient) {
  if (!registrationEnabled()) return false;
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user?.email_confirmed_at) return false;
  const result = await supabaseAuthAdmin().rpc("activate_trial", {
    p_user: user.id,
  });
  return !!result.data && !result.error;
}
