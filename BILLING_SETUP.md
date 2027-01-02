# ระบบสมาชิก Morii Queue System

## สถานะและขอบเขต

โค้ดรุ่นนี้ใช้ Stripe Sandbox เท่านั้น รับเฉพาะคีย์ทดสอบและปฏิเสธเหตุการณ์ live การตั้งค่าเริ่มต้นปิดการสร้างรายการชำระเงิน ปิดการสมัครร้านใหม่ และปิดหน้าจำลอง ราคาแพ็กเกจที่ยังไม่กำหนดเป็น `null` อย่ากำหนดเป็นศูนย์

ฐานพัฒนา MQS ที่เจ้าของยืนยันลง migration แล้ว ตรวจพบคิวเดิม 12 รายการ เจ้าของที่ใช้งานอยู่ 2 บัญชี และไม่มีการสร้างรายการทดลองหรือชำระเงินระหว่างการย้าย ประวัติบนคลาวด์ใช้เวลาลงจริง ส่วนไฟล์ในโครงการใช้เวลาสร้าง จึงต้องเทียบทั้งชื่อและ schema ก่อนนำเข้าทุกครั้ง

| ไฟล์ใน supabase/migrations | เวอร์ชันบนฐานพัฒนา | ผล |
| --- | --- | --- |
| 202612310001_ems_tracking.sql | 20270101035321 | เติมระบบพัสดุเดิมที่ยังขาด |
| 20270101034208_workspace_memberships.sql | 20270101035409 | ย้ายข้อมูลเข้า Legacy เพิ่ม RLS การสมัคร และ RPC |
| 20270101034214_stripe_billing.sql | 20270101035459 | สร้างคำสั่งซื้อและบันทึกการชำระแบบธุรกรรมเดียว |
| 20270101035636_workspace_permissions.sql | 20270101035818 | ย้ายฟังก์ชันสิทธิ์สูงไป mqs_private และปิดสิทธิ์ anon |
| 20270102031500_pro_max.sql | 20270102032353 | แยกสิทธิ์ Pro และ Max จำกัดกล้องและทีม และกรองงาน EMS |

## แพ็กเกจ Pro และ Max

หน้า /pricing ใช้ตัวเลือกรายเดือนและรายปีร่วมกันทั้งสองแพ็กเกจ ราคาและสิทธิ์แยกกัน ส่วนลดรายปีคำนวณจากราคารายเดือนของระดับเดียวกันเมื่อมีราคาทั้งคู่

| แพ็กเกจ | รหัสรายเดือน / รายปี | กล้องที่เปิดใช้งาน | ผู้ใช้รวมเจ้าของ | ฟีเจอร์ |
| --- | --- | --- | --- | --- |
| Pro | monthly / yearly | 10 | 2 | คิวไม่จำกัด สรุปการเงินและรายจ่าย อัปเดต EMS ด้วยตนเอง |
| Max | max_monthly / max_yearly | 50 | 8 | สิทธิ์ Pro พร้อมกำไรรายกล้อง โอกาสที่พลาดไป EMS ตามเวลาและแจ้งเตือนในแอป |
| ทดลอง 15 วัน | trial | 50 | 8 | ฟีเจอร์ Max หลังยืนยันอีเมล |
| ร้านเดิม | legacy | ไม่จำกัด | ไม่จำกัด | คงสิทธิ์เต็ม ไม่มีวันหมดอายุ |

นับจำนวนกล้องรายตัวตาม camera_units.active โดยไม่จำกัดรุ่น และนับผู้ใช้ตาม admin_members.active การซื้อ Pro ขณะเกินสิทธิ์จะถูกปฏิเสธก่อนส่งไปชำระเงิน เจ้าของเปิด /settings/billing เพื่อเลือกปิดรายการส่วนเกินได้แม้หมดอายุแล้ว การปิดมีผลทันที ไม่มีการลบประวัติ ตรวจคิวค้างก่อนยืนยัน ระหว่างมีคำสั่งซื้อ Pro รอชำระเงินจะเพิ่มหรือเปิดใช้งานใหม่ได้ไม่เกินเพดานของ Pro ถ้าเปลี่ยนโควตา ให้แก้ limits ใน src/lib/billing/plans.ts พร้อม migration ใหม่สำหรับ enforce_capacity และทดสอบการเปิดใช้งานซ้ำ

### การแจ้งเตือน EMS

- Pro ใช้ปุ่มอัปเดตด้วยตนเองได้เมื่อเชื่อมกับไปรษณีย์ไทยแล้ว งานตามเวลาตรวจเฉพาะ Max, Trial และ Legacy ที่ยังมีสิทธิ์ โดยใช้โควตาร่วมของบัญชีไปรษณีย์
- กำหนด THAILAND_POST_API_TOKEN, SUPABASE_SECRET_KEY, TRACKING_DAILY_LIMIT และ TRACKING_CRON_SECRET ที่สุ่มอย่างปลอดภัยอย่างน้อย 32 ตัวอักษรฝั่งเซิร์ฟเวอร์ ทดลองอัปเดตเองก่อนเปิด TRACKING_AUTO_SYNC_ENABLED=true แล้วตั้ง URL และรหัสลับใน Vault ตาม [สคริปต์ตั้งเวลารายชั่วโมง](supabase/optional/tracking_hourly.sql) บนฐานและปลายทาง HTTPS ทดสอบที่ได้รับอนุญาต สคริปต์นี้แยกจาก migration และยังไม่ได้เปิดใช้งาน
- ระหว่างเปิดเว็บอยู่ แอปตรวจข้อมูลในฐานทุก 5 นาที การตรวจนี้ไม่เรียกไปรษณีย์โดยตรง ในหน้า /tracking ดูรายการแจ้งเตือนตามเลขคิวและกล้อง ระบบเตือนเมื่อส่งถึงลูกค้าในวันนี้หรือเมื่อวาน พัสดุถึงร้านรอตรวจรับ เลยกำหนดส่งคืนหรือวันเผื่อคืน และเมื่อใกล้วันส่งคิวถัดไปใน 2 วัน ระดับเร่งด่วนในตารางเริ่มที่ 1 วัน เจ้าของร้านยังต้องตรวจรับเอง ไม่มีการส่ง LINE หรืออีเมล

## โครงสร้างและสิทธิ์

- `workspaces` เก็บข้อมูลร้าน `admin_members` เก็บสิทธิ์เดิม มี `workspace_members` เป็น view แบบ security invoker หนึ่งบัญชีอยู่ได้หนึ่งร้าน หลายบัญชีใช้สมาชิกเดียวกัน ยังคง Owner เดิมทุกคน Owner เท่านั้นที่ดูประวัติ จัดการเงิน เพิ่มแอดมิน หรือยกเลิกการต่ออายุ
- `registration_requests` เก็บคำขอที่ผ่านการตรวจและเวลายอมรับเงื่อนไข จำกัด 3 ครั้งต่ออีเมลและ 10 ครั้งต่อแหล่งที่มาต่อชั่วโมง ระบบใช้หัวข้อ IP จากพร็อกซี ให้พร็อกซีลบค่าจากผู้ใช้และเขียนทับทุกครั้ง หากไม่มี IP จะใช้กลุ่ม local ร่วมกัน
- Trigger ตอนสร้าง Auth user ผูก UUID ของคำขอกับอีเมลภายใน 10 นาที การแก้ user metadata ภายหลังให้สิทธิ์ไม่ได้ `activate_trial` ตรวจอีเมลที่ยืนยันแล้ว ล็อกคำขอ สร้างร้าน เจ้าของ วิธีส่ง หมวดค่าใช้จ่าย และสิทธิ์ 15 วันในธุรกรรมเดียว ยืนยันซ้ำคืนร้านเดิม `trial_history` บังคับไม่ซ้ำตามบัญชี ชื่อร้านที่ตัดช่องว่างและปรับตัวพิมพ์ และเบอร์โทรที่ปรับรูปแบบแล้ว เป็นเกณฑ์เบื้องต้น ยังไม่มีการพิสูจน์นิติบุคคลหรือ OTP โทรศัพท์ จัดขั้นตอนตรวจร้านชื่อเหมือนกันและเบอร์ที่เปลี่ยนเจ้าของก่อนเปิดสาธารณะ
- `subscription_plans` เก็บระยะเวลาและสกุลเงิน `subscriptions` เก็บสถานะ สิทธิ์ถึงวันใด และสถานะ Stripe แยกกัน วันหมดอายุมีผลทันทีที่ถึงเวลา แม้ไม่มีงาน cron เปลี่ยนค่าคอลัมน์ status สถานะ canceled หรือ past_due ยังใช้ระยะที่จ่ายแล้วได้ เมื่อหมดอายุยังเข้าสู่ระบบได้ ผู้ดูแลร้านเห็นข้อความติดต่อ Owner ส่วน Owner เปิดหน้าสมาชิกเพื่อต่ออายุได้ ข้อมูลคิวเดิมยังอยู่ ระบบเตือนในแอป ไม่มีการส่งอีเมลเตือน
- `stripe_customers` จับคู่ร้านกับลูกค้า Stripe `billing_orders` เก็บราคา ณ เวลาซื้อและอนุญาตให้มีรายการค้างหนึ่งรายการต่อร้าน `payments` ใช้รหัส PaymentIntent หรือ invoice เป็นคีย์เฉพาะ `stripe_webhook_events` กันเหตุการณ์ซ้ำ ไม่มีข้อมูลบัตรหรือ payload เต็ม ตารางเหล่านี้แยกจากรายรับและค่าใช้จ่ายร้านกล้อง
- RLS ตรวจ workspace และสิทธิ์สมาชิก Foreign key แบบหลายคอลัมน์ปฏิเสธการเชื่อมข้อมูลข้ามร้าน ฟังก์ชันที่เขียนคิวตรวจร้านก่อนเข้าถึงแถว การอ่านจากหน้าปฏิทิน รายงาน และ export ใช้ session ผู้ใช้ รักษา bucket `camera-model-images` เป็น private ชื่อใหม่เป็น `workspaceUUID_fileUUID` ชื่อไฟล์ UUID เดี่ยวใช้กับ Legacy เท่านั้น ทุกครั้งที่ดาวน์โหลดต้องตรวจสิทธิ์
- งานติดตาม EMS แบบกดเองส่ง workspace จาก session งานตามเวลาตรวจเฉพาะร้านที่ยังมีสิทธิ์และใช้โควตาผู้ให้บริการร่วมกัน ตั้ง `workspaces.return_address` แยกร้าน ค่า `TRACKING_RETURN_ADDRESS` ใช้สำรองเฉพาะ Legacy อย่าเปิด schema `mqs_private` ใน Data API

## วิธีลงบนฐานทดสอบใหม่และการย้อนกลับ

1. สำรองฐานข้อมูล Auth และไฟล์ Storage พร้อมตรวจว่าสามารถกู้คืนในระบบแยกได้ บันทึกจำนวนแถวและสิทธิ์เดิม กำหนดช่วงหยุดเขียนข้อมูล ปิดงานติดตามชั่วคราว คงการสมัครและการชำระเงินในสถานะปิด
2. ฐานว่างให้ใช้ SQL Editor รันไฟล์ทั้งหมดใน `supabase/migrations` ตามชื่อเรียงจากน้อยไปมาก ไฟล์ละครั้ง ฐานที่มีข้อมูลแล้วให้ตรวจ migration ก่อนหน้า รวมถึงตาราง EMS การเงิน และ image_path แล้วรันเฉพาะที่ขาด ห้าม reset หรือ push ทั้งชุดเมื่อประวัติไม่ตรงกัน ไฟล์ใหม่ใช้ transaction แยกกัน หากล้มเหลวให้ตรวจสาเหตุและเริ่มจากไฟล์ที่ยังไม่สำเร็จ
3. ตรวจคิว สมาชิก การเตรียมกล้อง การค้นรูป การส่งออก และสิทธิ์ด้วยผู้ใช้จากสองร้านจริงในระบบทดสอบ ตรวจการปฏิเสธผ่าน REST, RPC, Storage และ API ด้วย ID ของอีกร้าน เทียบจำนวนข้อมูลตามตัวอย่าง แล้วเปิดใช้งานแอปรุ่นที่รองรับ workspace พร้อมกับ schema นี้

```sql
select w.id, s.plan, s.status,
 (select count(*) from public.bookings b where b.workspace_id=w.id) as bookings,
 (select count(*) from public.admin_members a where a.workspace_id=w.id and a.active and a.role='owner') as owners
from public.workspaces w join public.subscriptions s on s.workspace_id=w.id;
select tablename from pg_tables where schemaname='public' and not rowsecurity;
select has_function_privilege('authenticated','public.apply_billing_event(jsonb)','EXECUTE');
```

4. ถ้าต้องหยุดใช้งาน ให้ปิดการสมัครและการสร้างรายการใหม่ หยุดรับคำสั่งซื้อหน้าเว็บ เก็บรายการค้างและ event ID เพื่อกระทบยอด ปิด MQS_BILLING_ENABLED จะปิด webhook ด้วย จึงต้องส่งซ้ำจาก Stripe หลังเปิดใหม่ การปิดธงไม่ได้ยกเลิกการต่ออายุที่ Stripe ตรวจรายการค้างใน Sandbox โดยตรง
5. หากต้องใช้แอปรุ่นเก่า ให้กู้ backup ก่อน migration ไปยังฐานแยกเฉพาะ Legacy ตรวจ Auth/Storage เทียบจำนวนแถวและนำการเปลี่ยนแปลงที่เกิดภายหลังกลับมาโดยแยกร้านก่อนสลับการเชื่อมต่อ ห้ามชี้แอปที่ไม่มีการแยกร้านไปที่ฐานหลายร้าน ห้ามลบตารางหรือปิด RLS เพื่อย้อนกลับ หากมีร้านใหม่แล้วให้แก้แบบเดินหน้าด้วย migration ใหม่และรักษาข้อมูลเดิมทุกชุด

## การตั้งค่า Supabase และอีเมล

การปิด `MQS_PUBLIC_REGISTRATION_ENABLED` ปิดเฉพาะการสมัครผ่านแอป ต้องตั้งค่าใน Authentication → Sign In / Providers แยกด้วย ฐานพัฒนา MQS ปิด Allow new users to sign up แล้วและยังเปิด Confirm email ตรวจยืนยันผ่าน `GET /auth/v1/settings` ว่า `disable_signup=true` และ `mailer_autoconfirm=false` บัญชีที่ไม่มีคำขอสมัครจากเซิร์ฟเวอร์จะไม่ได้รับ workspace หรือช่วงทดลองใช้เอง แม้จะแก้ข้อมูลโปรไฟล์ย้อนหลัง

- คัดลอกเฉพาะตัวแปรที่ต้องใช้จาก `.env.example` ลงไฟล์ env ที่ Git ละเว้น กำหนด `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` ของฐานทดสอบ และ `NEXT_PUBLIC_APP_URL` เป็น origin ที่เชื่อถือได้ เช่น `http://localhost:3000` ฝั่งเซิร์ฟเวอร์ใช้ `SUPABASE_SECRET_KEY` เฉพาะงานที่ต้องใช้สิทธิ์สูง ห้ามเติม NEXT_PUBLIC ให้คีย์ลับ การเข้าสู่ระบบของสมาชิกเดิมใช้เพียง URL และ publishable key
- คง Allow new users to sign up ปิดไว้ระหว่างเตรียม ตั้ง Confirm email ให้เปิด กำหนด Site URL และอนุญาต redirect ไป `/auth/confirm` บน origin เดียวกัน ตั้ง SMTP สำหรับทดสอบ และใช้ลิงก์นี้ในเทมเพลต Confirm signup ตาม [คู่มือ Supabase SSR](https://supabase.com/docs/guides/auth/server-side/nextjs)

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email">ยืนยันอีเมลและเริ่มทดลองใช้</a>
```

- ตั้ง `MQS_TERMS_URL` และ `MQS_PRIVACY_URL` เป็น HTTPS ของเอกสารที่อนุมัติแล้ว ต้องมีทั้งสองลิงก์จึงสมัครได้ หลังตรวจการแยกร้านและได้รับอนุมัติเปิดทดสอบในฐานแยก จึงเปิด Allow new users to sign up และตั้ง `MQS_PUBLIC_REGISTRATION_ENABLED=true` ทดสอบลิงก์จริง การเข้าสู่ระบบซ้ำและบัญชีซ้ำ เปิดการป้องกันรหัสผ่านรั่วไหลเมื่อแผน Supabase รองรับ กำหนดระยะเวลาเก็บคำขอสมัครที่ไม่ได้ใช้งานและจำกัดการเข้าถึงข้อมูลส่วนบุคคล

## ราคาและ Stripe Sandbox

1. สร้าง Sandbox แยกจากระบบจริงใน Dashboard เปิดบัตรและ PromptPay ใน Payment methods ตรวจสิทธิ์บัญชีไทยและสกุล THB ตั้ง Customer Portal ให้เปลี่ยนวิธีจ่ายและยกเลิกเมื่อสิ้นรอบ ปิดการเปลี่ยนแผนกลางรอบ คูปอง การคิดราคาแบบปรับตามประเทศ และการคิดยอดเพิ่มเติมสำหรับชุดทดสอบนี้
2. เมื่อได้ราคาที่อนุมัติแล้ว ให้สร้าง Product สำหรับแต่ละระดับและระยะพร้อม Price สองตัวต่อ Product แบบชำระครั้งเดียวและแบบวนซ้ำทุกหนึ่งเดือนหรือหนึ่งปี ทั้งคู่ต้องเป็นราคา THB เดียวกันต่อหนึ่งหน่วย ตั้งค่าจากตารางนี้แล้วเริ่มเซิร์ฟเวอร์ใหม่

| ค่า | Pro รายเดือน | Pro รายปี |
| --- | --- | --- |
| จำนวนเต็มหน่วยสตางค์ | MQS_MONTHLY_SATANG | MQS_YEARLY_SATANG |
| Product | STRIPE_MONTHLY_PRODUCT_ID | STRIPE_YEARLY_PRODUCT_ID |
| Price บัตร | STRIPE_MONTHLY_RECURRING_PRICE_ID | STRIPE_YEARLY_RECURRING_PRICE_ID |
| Price พร้อมเพย์ | STRIPE_MONTHLY_ONETIME_PRICE_ID | STRIPE_YEARLY_ONETIME_PRICE_ID |

| ค่า | Max รายเดือน | Max รายปี |
| --- | --- | --- |
| จำนวนเต็มหน่วยสตางค์ | MQS_MAX_MONTHLY_SATANG | MQS_MAX_YEARLY_SATANG |
| Product | STRIPE_MAX_MONTHLY_PRODUCT_ID | STRIPE_MAX_YEARLY_PRODUCT_ID |
| Price บัตร | STRIPE_MAX_MONTHLY_RECURRING_PRICE_ID | STRIPE_MAX_YEARLY_RECURRING_PRICE_ID |
| Price พร้อมเพย์ | STRIPE_MAX_MONTHLY_ONETIME_PRICE_ID | STRIPE_MAX_YEARLY_ONETIME_PRICE_ID |

3. ไม่ต้องแก้ UI เมื่อต้องปรับราคา ให้สร้าง Price ใหม่และเปลี่ยนค่าทั้งชุด ระบบคำนวณยอดประหยัดจากส่วนต่างจริงเทียบกับรายเดือน 12 ครั้ง รายการเก่าอ้างอิงราคาเดิม ตรวจคำสั่งซื้อค้างก่อนเปลี่ยนราคา
4. ใส่ restricted test key `rk_test_` ใน `STRIPE_SECRET_KEY` ให้สิทธิ์เท่าที่จำเป็นสำหรับอ่าน Price, Invoice, Charge และ Subscription สร้างและอ่าน Customer, Checkout Session, PaymentIntent รวมถึงยืนยัน PaymentIntent และสร้าง Portal session ไม่ต้องมี publishable key ของ Stripe ในเบราว์เซอร์ ใช้ SDK 23.4.0 และ API 2026-12-16.endive
5. ตั้ง webhook ใน Sandbox ให้ตรง API version หรือใช้ `stripe listen --forward-to localhost:3000/api/stripe/webhook` เก็บ signing secret ของ endpoint หรือ CLI ที่ใช้งานจริงใน `STRIPE_WEBHOOK_SECRET` เปิดเหตุการณ์ต่อไปนี้

```text
payment_intent.succeeded
payment_intent.payment_failed
payment_intent.canceled
checkout.session.completed
checkout.session.async_payment_succeeded
checkout.session.async_payment_failed
checkout.session.expired
invoice.paid
invoice.payment_failed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
charge.dispute.created
charge.refunded
radar.early_fraud_warning.created
```

6. เฉพาะเมื่อพร้อมทดสอบ Sandbox ตั้ง `MQS_BILLING_DEMO_MODE=false` และ `MQS_BILLING_ENABLED=true` ใช้บัญชี Owner ของร้านทดลองแยกจาก Legacy ทดสอบการสแกนผ่านเครื่องมือทดสอบของ Stripe และใช้บัตรทดสอบเท่านั้น
7. [PromptPay](https://docs.stripe.com/payments/promptpay) ใช้ PaymentIntent ครั้งเดียวผ่าน QR ที่ Stripe ส่งกลับ ไม่มีตัวเลขเวลาหมดอายุในข้อมูล QR ของ SDK นี้ จึงไม่แสดงเวลานับถอยหลังสมมติ เมื่อรับสถานะหมดอายุหรือชำระล้มเหลวให้เริ่มใหม่ การต่ออายุแผนเดิมก่อนหมดอายุนับต่อจากเวลาสิ้นสุดเดิม ถ้าหมดแล้วนับจากวันที่ Stripe ยืนยัน คำนวณตามปฏิทินกรุงเทพฯ การซื้อระหว่างทดลองเริ่มรอบชำระทันที
8. [การสมัครด้วยบัตร](https://docs.stripe.com/billing/subscriptions/webhooks) ใช้ Checkout แบบ subscription และยึดช่วงเวลาใน invoice ที่จ่ายจริง การกลับจาก Checkout ไม่ให้สิทธิ์ การเปลี่ยนแผนหรือเปลี่ยนจากพร้อมเพย์เป็นบัตรทำเมื่อสิ้นรอบ กรณีบัตรให้ยกเลิกต่ออายุก่อน หากออกจาก Checkout ก่อนจ่ายให้เลือกวิธีและแผนเดิมเพื่อเปิดรายการเดิมอีกครั้ง
9. [Webhook](https://docs.stripe.com/webhooks) ตรวจลายเซ็นบน raw body ตรวจข้อมูลปัจจุบันจาก Stripe และเก็บผลแบบ atomic หากล้มเหลว ตรวจ Workbench แล้วส่ง event เดิมซ้ำ ตรวจรายการ `billing_orders` ที่ค้างและยังไม่มี provider_id ก่อนพ้นระยะ idempotency หากเกินระยะต้องตรวจ Stripe ด้วย metadata ก่อนแก้สถานะ ห้ามสร้างยอดใหม่โดยไม่กระทบยอด ตรวจ `stripe_webhook_events.needs_review` สำหรับ refund, dispute และ fraud warning ระบบบันทึกเพื่อให้ทีมตรวจต่อ ไม่มีการเพิกถอนสิทธิ์อัตโนมัติจากเหตุการณ์เหล่านี้

## ทดสอบโดยไม่ชำระเงิน

ตั้งเพียง `MQS_BILLING_DEMO_MODE=true` ใน `.env.local` แล้วรัน `pnpm dev` เปิด `/pricing`, `/register` และ `/billing-preview` สลับพร้อมเพย์กับบัตร สถานะรอ ตรวจสอบ สำเร็จ ล้มเหลว QR หมดอายุ และดูสมาชิกที่ยังใช้งานหรือหมดอายุ หน้าจำลองใช้ข้อมูลสมมติ ไม่สร้างบัญชี ไม่เรียก Stripe ไม่เขียนฐานข้อมูล ไม่มี QR ที่ใช้จ่ายได้ และเปิดไม่ได้ใน production build หน้า `/checkout` และ `/settings/billing` ยังตรวจสิทธิ์ตามปกติ

รัน `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` และ `pnpm test:e2e` ทีละคำสั่ง ปิด dev server ที่พอร์ต 3000 ก่อนทดสอบ หากใช้ Chrome ที่ติดตั้งไว้ใน Windows ให้ตั้ง `$env:PLAYWRIGHT_CHANNEL='chrome'` ชุดทดสอบ database ใช้ PGlite และ Auth/Storage จำลอง การทดสอบ concurrent sessions เพิ่มเติมต้องใช้ `MQS_TEST_DATABASE_URL` ของ PostgreSQL ว่างที่ทิ้งได้เท่านั้น ห้ามใช้ URL ของ Supabase

## ก่อนเปิดใช้งานจริง

- [ ] ตรวจสิทธิ์ด้วยบัญชีและไฟล์จริงอย่างน้อยสองร้าน ลองปลอม ID ข้ามร้านและปิดสิทธิ์ระหว่างใช้งาน ตรวจ Supabase Security Advisor ตาราง server-only ที่เปิด RLS และไม่มี client policy ตั้งใจปิดการเข้าถึงทั้งหมด
- [ ] ทดสอบ SMTP การสมัครจริง การยืนยันซ้ำ การกู้บัญชี การจำกัดอัตรา และการจัดการชื่อร้านซ้ำ ตรวจเอกสารยินยอมและมาตรการคุ้มครองข้อมูล
- [ ] ทดสอบ Sandbox ครบทั้งการชำระ ล้มเหลว หมดเวลา การยกเลิก การต่ออายุด้วย Test Clock และ webhook ซ้ำหรือสลับลำดับ ตรวจ receipt และกำหนดผู้รับผิดชอบรายการที่ต้องกระทบยอด
- [ ] ยืนยันราคา ภาษี เอกสารบัญชี และพิจารณา [Stripe Tax](https://docs.stripe.com/billing/taxes/collect-taxes) ก่อนเปลี่ยนกติกาตรวจยอด ปัจจุบันไม่ได้เปิด automatic tax
- [ ] ทดสอบ backup และ rollback แยกกุญแจแต่ละระบบ ตั้ง monitoring และแจ้งเตือนเมื่อ webhook ผิดพลาด ตรวจ CSP และ HTTPS ตรวจสอบสิทธิ์คีย์อีกครั้ง การรับเงินจริงต้องผ่านการเปลี่ยนโค้ดที่ตรวจทานและอนุมัติใหม่โดยเฉพาะ
