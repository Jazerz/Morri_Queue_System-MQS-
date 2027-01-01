import { Frame, Heading } from "@/components/billing/frame";
import { registrationEnabled, demoMode } from "@/lib/billing/config";
import { Registration } from "./registration";
export const dynamic = "force-dynamic";
export default function Register() {
  return (
    <Frame>
      <Heading
        title="สมัครบัญชีเจ้าของร้าน"
        subtitle="เริ่มทดลองใช้ฟรี 15 วันหลังยืนยันอีเมล ไม่ต้องใช้บัตรเครดิต"
      />
      <Registration
        enabled={registrationEnabled()}
        demo={demoMode()}
        terms={process.env.MQS_TERMS_URL}
        privacy={process.env.MQS_PRIVACY_URL}
      />
    </Frame>
  );
}
