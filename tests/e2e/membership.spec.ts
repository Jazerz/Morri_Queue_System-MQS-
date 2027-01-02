import { test, expect } from "@playwright/test";
test("Thai pricing, keyboard FAQ and responsive card alignment", async ({
  page,
}, info) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "ดูแพ็กเกจและราคา" }).click();
  await expect(page.locator("article")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "เร็ว ๆ นี้" })).toHaveCount(2);
  for (const btn of await page.locator("article button").all())
    await expect(btn).toBeDisabled();
  const pro = page.locator("article").nth(1),
    max = page.locator("article").nth(2);
  await expect(pro).toContainText("กล้อง 10 ตัว");
  await expect(max).toContainText("กล้อง 50 ตัว");
  await expect(max).toContainText("ติดตาม EMS อัตโนมัติ");
  await page.getByRole("button", { name: "รายปี", exact: true }).click();
  await expect(pro).toContainText("ชำระปีละครั้ง");
  await expect(max).toContainText("ชำระปีละครั้ง");
  await page.getByRole("button", { name: "รายเดือน", exact: true }).click();
  await expect(max).toContainText("ชำระทุกเดือน");
  await page.evaluate(() => document.fonts.ready);
  const cards = await page
    .locator("article")
    .evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().toJSON()),
    );
  if (info.project.name === "desktop") {
    expect(new Set(cards.map((c) => c.height)).size).toBe(1);
    expect(new Set(cards.map((c) => c.y)).size).toBe(1);
  } else expect(cards[0].bottom).toBeLessThan(cards[1].top);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: "tmp/pricing-" + info.project.name + ".png",
    fullPage: true,
  });
  await expect(page.locator("summary")).toHaveCount(7);
  await page.locator("summary").first().press("Enter");
  await expect(page.locator("details p").first()).toBeVisible();
  await page.getByText("ทดลองใช้ฟรี 15 วัน", { exact: true }).click();
  await expect(page.getByLabel("ชื่อร้าน")).toBeVisible();
  if (process.env.MQS_TEST_BUILD === "true") {
    await expect(page.getByLabel("ชื่อร้าน")).toBeDisabled();
    await expect(page.getByText(/ยังไม่เปิดรับสมัครร้านใหม่/)).toBeVisible();
    return;
  }
  await page.getByLabel("ชื่อร้าน").fill("ร้านตัวอย่าง");
  await page.getByLabel("ชื่อและนามสกุล").fill("เจ้าของ ทดสอบ");
  await page.getByLabel("อีเมล", { exact: true }).fill("test@example.com");
  await page.getByLabel("เบอร์โทรศัพท์").fill("0891234567");
  for (const name of ["password", "confirm"])
    await page.locator("#" + name).fill("test-password-9");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "จำลองการสมัคร" }).click();
  await expect(page.getByText(/ไม่มีการสร้างบัญชี/)).toBeVisible();
});
test("development preview never enables checkout or changes protected pages", async ({
  page,
}, info) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("stripe.com")) requests.push(r.url());
  });
  await page.goto("/checkout?plan=monthly");
  await expect(page).toHaveURL(/login\?checkout=monthly/);
  await page.goto("/checkout?plan=max_yearly");
  await expect(page).toHaveURL(/login\?checkout=max_yearly/);
  await page.goto("/settings/billing");
  await expect(page).toHaveURL(/\/login$/);
  const result = await page.goto("/billing-preview");
  if (process.env.MQS_TEST_BUILD === "true") {
    expect(result?.status()).toBe(404);
    return;
  }
  await page.getByRole("button", { name: "สร้าง QR Code พร้อมเพย์" }).click();
  await expect(page.getByText(/สแกนไม่ได้/)).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: "tmp/checkout-" + info.project.name + ".png",
    fullPage: true,
  });
  for (const state of ["expired", "failed", "processing", "paid"]) {
    await page.getByRole("combobox").selectOption(state);
    await expect(page.locator(".mq-note")).toBeVisible();
  }
  await expect(page.getByText("หมดอายุโดยประมาณ")).toHaveCount(0);
  await expect(
    page.getByText("ชำระเงินสำเร็จ", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "บัตรเครดิต / เดบิต" }).click();
  await expect(page.getByText(/ต่ออายุอัตโนมัติทุกเดือน/)).toBeVisible();
  await page.getByRole("button", { name: "ไปชำระเงินผ่าน Stripe" }).click();
  await expect(page.locator(".mq-note")).toContainText("กำลังรอการชำระเงิน");
  await page.getByRole("link", { name: "หมดอายุ", exact: true }).click();
  await expect(page.getByText(/สมาชิกของคุณหมดอายุแล้ว/)).toBeVisible();
  expect(requests).toEqual([]);
});
