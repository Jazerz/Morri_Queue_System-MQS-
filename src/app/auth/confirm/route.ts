import { redirect } from "next/navigation";
import { registrationEnabled } from "@/lib/billing/config";
import { activate } from "@/lib/billing/signup";
import { supabaseServer } from "@/lib/supabase/server";
export async function GET(request: Request) {
  const token_hash = new URL(request.url).searchParams.get("token_hash");
  if (!registrationEnabled() || !token_hash)
    redirect("/login?verification=failed");
  const db = await supabaseServer();
  const { error } = await db.auth.verifyOtp({ token_hash, type: "email" });
  if (!error && (await activate(db))) redirect("/dashboard?welcome=1");
  if (!error) await db.auth.signOut({ scope: "local" });
  redirect("/login?verification=failed");
}
