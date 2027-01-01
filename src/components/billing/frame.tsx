import Link from "next/link";
import { Camera, ArrowUpRight } from "lucide-react";
import { demoMode } from "@/lib/billing/config";
export function Frame({
  children,
  account = false,
}: {
  children: React.ReactNode;
  account?: boolean;
}) {
  return (
    <div className="mq">
      <header>
        <Link className="mq-logo" href={account ? "/dashboard" : "/pricing"}>
          <Camera size={38} />
          <span>
            morii<small>QUEUE SYSTEM</small>
          </span>
        </Link>
        <Link className="mq-button" href={account ? "/dashboard" : "/login"}>
          {account ? "กลับหน้าหลัก" : "เข้าสู่ระบบ"}
          <ArrowUpRight size={16} />
        </Link>
      </header>
      {demoMode() && (
        <div className="mq-demo">
          โหมดทดสอบ · ไม่มีการเรียกเก็บเงิน ·{" "}
          <Link href="/billing-preview">ดูตัวอย่าง</Link>
        </div>
      )}
      <main>{children}</main>
    </div>
  );
}
export function Heading({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mq-hero">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}
