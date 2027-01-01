"use client";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useActionState, useState } from "react";
import { register } from "./actions";
export function Registration({
  enabled,
  demo,
  terms,
  privacy,
}: {
  enabled: boolean;
  demo: boolean;
  terms?: string;
  privacy?: string;
}) {
  const [shown, toggle] = useState(false);
  const [state, action, pending] = useActionState(register, undefined);
  return (
    <section className="mq-register mq-card mq-stack">
      {state?.ok ? (
        <div role="status" className="mq-note">
          {state.message}
        </div>
      ) : (
        <form action={action} className="mq-stack">
          {!enabled && !demo && (
            <p className="mq-note">
              ยังไม่เปิดรับสมัครร้านใหม่
              คุณสามารถดูแบบฟอร์มได้โดยไม่ต้องกรอกข้อมูล
            </p>
          )}
          <fieldset
            disabled={pending || (!enabled && !demo)}
            className="mq-stack"
          >
            <label>
              ชื่อร้าน
              <input
                required
                name="shop"
                autoComplete="organization"
                maxLength={120}
              />
            </label>
            <label>
              ชื่อและนามสกุล
              <input required name="name" autoComplete="name" maxLength={120} />
            </label>
            <div className="mq-fields">
              <label>
                อีเมล
                <input
                  required
                  type="email"
                  name="email"
                  autoComplete="email"
                />
              </label>
              <label>
                เบอร์โทรศัพท์
                <input
                  required
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  placeholder="08X XXX XXXX"
                />
              </label>
            </div>
            <div className="mq-fields">
              {["password", "confirm"].map((name, i) => (
                <div key={name}>
                  <label htmlFor={name}>
                    {i ? "ยืนยันรหัสผ่าน" : "รหัสผ่าน"}
                  </label>
                  <div className="mq-password">
                    <input
                      required
                      id={name}
                      name={name}
                      type={shown ? "text" : "password"}
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                    />
                    {!i && (
                      <button
                        type="button"
                        aria-label={shown ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                        onClick={() => toggle(!shown)}
                      >
                        {shown ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <p>
              ใช้รหัสผ่านอย่างน้อย 12 ตัวอักษร มีทั้งตัวอักษร ตัวเลข
              และอักขระพิเศษ
            </p>
            <label className="mq-check">
              <input type="checkbox" name="accepted" required />
              <span>
                ฉันยอมรับ{" "}
                <a href={terms} target="_blank" rel="noopener">
                  เงื่อนไขการใช้บริการ
                </a>{" "}
                และ{" "}
                <a href={privacy} target="_blank" rel="noopener">
                  นโยบายความเป็นส่วนตัว
                </a>
              </span>
            </label>
          </fieldset>
          {state && !state.ok && (
            <div role="alert" className="mq-error">
              {state.message}
            </div>
          )}
          <button
            className="mq-button solid"
            disabled={pending || (!enabled && !demo)}
          >
            {pending
              ? "กำลังสมัคร…"
              : demo
                ? "จำลองการสมัคร"
                : "สมัครและรับอีเมลยืนยัน"}
          </button>
        </form>
      )}
      <p>
        มีบัญชีแล้ว? <Link href="/login">เข้าสู่ระบบ</Link>
      </p>
    </section>
  );
}
