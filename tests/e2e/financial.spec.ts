import { expect, test, type Page } from "@playwright/test";
import { monthRange, addDays } from "../../src/lib/dates";

test("table availability opens a cancellable inquiry without creating a record", async ({
  page,
}) => {
  await page.goto("/demo/bookings");
  await page
    .getByRole("button", { name: "เพิ่มคิวในตาราง", exact: true })
    .click();
  const table = page.getByRole("form", { name: "เพิ่มคิวในตาราง" });
  const day = addDays(monthRange().start, 14);
  await table.getByLabel("วันเริ่มเช่า").fill(day);
  await table.getByLabel("วันสิ้นสุดเช่า").fill(day);
  await table
    .getByRole("button", { name: "บันทึกโอกาสที่พลาดไป" })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("มูลค่าค่าเช่า")).toHaveValue("450");
  await dialog.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await expect(table.getByLabel("วันเริ่มเช่า")).toHaveValue(day);
  await page.getByRole("link", { name: "Financial", exact: true }).click();
  await expect(page.locator(".fin-split")).toContainText("4 ครั้ง");
});

async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
test("owner dashboard, date ranges, camera detail and original booking", async ({
  page,
}, info) => {
  await page.goto("/demo/financial");
  await expect(page.locator(".fin-kpi")).toHaveCount(3);
  await expect(page.locator(".fin-chart svg")).toHaveCount(1);
  await expect(page.locator(".fin-split section")).toHaveCount(2);
  await fits(page);
  await page.screenshot({
    path: "test-results/financial-" + info.project.name + ".png",
    fullPage: true,
  });
  await page.getByRole("slider").hover();
  await expect(page.locator(".fin-tip")).toContainText("รายได้");
  await page.getByLabel("ช่วงเวลา", { exact: true }).selectOption("custom");
  await page.getByLabel("ตั้งแต่วันที่").fill(monthRange().start);
  await page.getByLabel("ถึงวันที่").fill(monthRange().start);
  await page.getByRole("button", { name: "แสดงผล" }).click();
  await expect(page.locator(".fin-kpi").first()).toContainText("฿450");
  await page.getByText("ดูทั้งหมด").first().click();
  await expect(page).toHaveURL(/tab=cameras.*range=custom/);
  await fits(page);
  await page.getByRole("button", { name: /CAN-01/ }).click();
  await expect(page.getByRole("dialog")).toContainText("ประวัติการเช่า");
  await page.getByText("เปิดคิว 101").click();
  await expect(page.getByRole("dialog")).toContainText("แก้ไขคิว");
});

test("expense creation, category, edit, search, void and reconciliation", async ({
  page,
}, info) => {
  await page.goto("/demo/financial?tab=expenses");
  await page.getByText("จัดการหมวดหมู่").click();
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "บันทึก", exact: true });
  await dialog.getByLabel("ชื่อหมวดหมู่").fill("ทดสอบ");
  await save.click();
  await page.getByRole("button", { name: "บันทึกรายจ่าย" }).click();
  await dialog.getByLabel("หมวดหมู่").selectOption({ label: "ทดสอบ" });
  await dialog.getByLabel("รายการ").fill("ค่าซ่อมฝา");
  await dialog.getByLabel("จำนวนเงิน").fill("120.25");
  await dialog.getByLabel("ประเภทรายจ่าย").selectOption("camera");
  await dialog
    .getByLabel("กล้องที่เกี่ยวข้อง")
    .fill("Canon PowerShot G7 X II · CAN-01 · ดำ");
  await page.screenshot({
    path: "test-results/financial-editor-" + info.project.name + ".png",
  });
  await save.click();
  await page.getByLabel("ค้นหารายจ่าย").fill("ค่าซ่อมฝา");
  await expect(page.locator(".fin-table tbody tr")).toHaveCount(1);
  await fits(page);
  await page.getByRole("button", { name: "แก้ไข", exact: true }).click();
  await dialog.getByLabel("จำนวนเงิน").fill("125");
  await save.click();
  await expect(page.locator(".panel-heading")).toContainText("฿125");
  await page.getByRole("link", { name: "ภาพรวม", exact: true }).click();
  await expect(page.locator(".fin-kpi").nth(1)).toContainText("฿490.5");
  await page.getByRole("link", { name: "รายจ่าย", exact: true }).click();
  await page.getByLabel("ค้นหารายจ่าย").fill("ค่าซ่อมฝา");
  await page.getByLabel("ยกเลิกรายการ").click();
  await dialog.getByText("ยืนยันการยกเลิกรายการ").click();
  await expect(page.locator(".fin-table")).toHaveCount(0);
});

test("demand suggestion, manual price, unknown model estimate and void", async ({
  page,
}) => {
  await page.goto("/demo/financial?tab=demand");
  await fits(page);
  await page.getByRole("button", { name: "บันทึกโอกาสที่พลาดไป" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("รุ่นกล้องที่ต้องการ")
    .selectOption({ label: "Canon PowerShot G7 X II" });
  await dialog.getByLabel("จำนวนกล้อง").fill("2");
  await expect(dialog.getByLabel("มูลค่าค่าเช่า")).toHaveValue("900");
  await dialog.getByLabel("มูลค่าค่าเช่า").fill("850");
  await dialog.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expect(page.locator(".fin-missed")).toContainText("5 ครั้ง");
  await page.getByLabel("แก้ไข", { exact: true }).first().click();
  await dialog.getByLabel("รุ่นกล้องที่ต้องการ").selectOption("manual");
  await dialog.getByLabel("ชื่อรุ่นอื่น").fill("Example");
  await dialog.getByRole("button", { name: "บันทึก", exact: true }).click();
  await page
    .getByLabel("กรองรุ่นที่ต้องการ")
    .selectOption({ label: "Example" });
  await expect(page.locator(".fin-missed")).toContainText("—");
  await page.getByLabel("ยกเลิกรายการ").click();
  await dialog.getByText("ยืนยันการยกเลิกรายการ").click();
  await expect(page.locator(".fin-missed")).toContainText("0 ครั้ง");
});

test("unavailable model offers a confirmed inquiry without changing booking draft", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "เพิ่มคิวใหม่" }).click();
  const day = addDays(monthRange().start, 14);
  await page.getByLabel("ชื่อลูกค้า").fill("ทดสอบ");
  await page.getByLabel("วันเริ่มเช่า").fill(day);
  await page.getByLabel("วันสิ้นสุดเช่า").fill(day);
  await page
    .getByRole("button", { name: "บันทึกโอกาสที่พลาดไป" })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "บันทึกโอกาสที่พลาดไป" });
  await expect(dialog.getByLabel("วันที่เริ่มเช่า")).toHaveValue(day);
  await expect(dialog.getByLabel("มูลค่าค่าเช่า")).toHaveValue("450");
  await dialog.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expect(page.getByLabel("ชื่อลูกค้า")).toHaveValue("ทดสอบ");
  await expect(page.getByText("บันทึกโอกาสที่พลาดไปแล้ว")).toBeVisible();
});
