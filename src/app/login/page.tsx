import { Camera } from "lucide-react";
import Link from "next/link";
import { configured } from "@/lib/supabase/server";
import { LoginForm } from "@/components/login-form";
export const dynamic = "force-dynamic";
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    denied?: string;
    verification?: string;
    checkout?: string;
  }>;
}) {
  const ready = configured();
  const p = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <span className="brand-icon">
          <Camera size={28} />
        </span>
        <div className="eyebrow">MORII QUEUE SYSTEM</div>
        <h1>ยินดีต้อนรับกลับมา</h1>
        <p>ทุกกล้อง ทุกคิว ดูแลได้ในที่เดียว</p>
        {p.verification && (
          <div role="alert" className="mq-note">
            ลิงก์หมดอายุหรือเปิดร้านไม่สำเร็จ หากยืนยันแล้วให้ลองเข้าสู่ระบบ
            หรือติดต่อผู้ดูแล
          </div>
        )}
        <LoginForm
          denied={p.denied === "1"}
          configured={ready}
          checkout={
            p.checkout === "monthly" || p.checkout === "yearly"
              ? p.checkout
              : undefined
          }
        />
        <section className="new-shop">
          <h2>เพิ่งเริ่มใช้ Morii?</h2>
          <p>เริ่มต้นใช้งานฟรี ไม่ต้องใช้บัตรเครดิต</p>
          <Link className="mq-button solid" href="/register">
            ทดลองใช้ฟรี 15 วัน
          </Link>
          <Link href="/pricing">ดูแพ็กเกจและราคา</Link>
        </section>
        {!ready && (
          <p className="help">
            ยังไม่ได้เชื่อม Supabase จึงยังล็อกอินจริงไม่ได้{" "}
            <Link href="/setup">ดูวิธีตั้งค่า</Link>
          </p>
        )}
      </section>
    </main>
  );
}
