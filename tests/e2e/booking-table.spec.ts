import { test, expect, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { demoBookings, demoCatalog } from "../../src/lib/demo";
import { addDays, overlaps, thaiDate } from "../../src/lib/dates";
import type { Booking, BookingInput, Status } from "../../src/lib/types";

let harness: string;
let styles: string;
test.beforeAll(async () => {
  // Bundle the actual workspace with only the server-action transport replaced.
  // This exercises bidirectional saves without a live Supabase project.
  const require = createRequire(path.resolve("package.json"));
  const fromVitest = createRequire(require.resolve("vitest/package.json"));
  const fromVite = createRequire(fromVitest.resolve("vite/package.json"));
  const esbuild = fromVite("esbuild") as {
    build: (
      options: Record<string, unknown>,
    ) => Promise<{ outputFiles: { text: string }[] }>;
  };
  const result = await esbuild.build({
    entryPoints: [path.resolve("tests/e2e/fixtures/booking-workspace.tsx")],
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    alias: {
      "@/app/financial-actions": path.resolve(
        "tests/e2e/fixtures/booking-actions.ts",
      ),
      "@/app/actions": path.resolve("tests/e2e/fixtures/booking-actions.ts"),
    },
  });
  harness = result.outputFiles[0].text;
  styles = (await readFile("src/app/globals.css", "utf8")).replace(
    /^@import .*$/gm,
    "",
  );
});

async function openIsolatedWorkspace(page: Page) {
  const bookings: Booking[] = [];
  let rejectSave = false;
  let rejectedStatus: "conflict" | "stale" | null = null;
  const statusWrites: { id: string; version: number; status: Status }[] = [];
  const noteWrites: { id: string; version: number; notes: string }[] = [];
  let rejectNotes = false;
  await page.route(/\/test-(workspace|table|tracking)(\?.*)?$/, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/test-styles.css"></head><body><div id="root"></div><script src="/test-workspace.js"></script></body></html>',
    }),
  );
  await page.route("**/test-styles.css", (route) =>
    route.fulfill({ contentType: "text/css", body: styles }),
  );
  await page.route("**/test-workspace.js", (route) =>
    route.fulfill({
      contentType: "text/javascript; charset=utf-8",
      body: harness,
    }),
  );
  await page.route("**/api/preparation", (route) =>
    route.fulfill({ json: { today: "2026-10-28", tasks: [] } }),
  );
  await page.route("**/api/bookings?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const id = params.get("id");
    return route.fulfill({
      json: id
        ? bookings.find((b) => b.id === id)
        : bookings.filter((b) =>
            b.booking_cameras.some((c) =>
              overlaps(
                c.blocked_start,
                c.blocked_end,
                params.get("start")!,
                params.get("end")!,
              ),
            ),
          ),
    });
  });
  await page.route("**/test-booking-save", async (route) => {
    if (rejectSave)
      return route.fulfill({
        json: {
          ok: false,
          code: "conflict",
          error: "กล้องมีคิวทับซ้อน กรุณาตรวจข้อมูลล่าสุด",
        },
      });
    const input = route.request().postDataJSON() as BookingInput;
    const method = demoCatalog.deliveries.find(
      (d) => d.id === input.delivery_method_id,
    )!;
    const existing = bookings.find((b) => b.id === input.id);
    const id =
      input.id ??
      `00000000-0000-4000-8000-${String(bookings.length + 501).padStart(12, "0")}`;
    const booking: Booking = {
      ...input,
      id,
      reference: existing?.reference ?? bookings.length + 501,
      delivery_name: method.name,
      days_before: method.days_before,
      days_after: method.days_after,
      requires_address: method.requires_address,
      version: (existing?.version ?? 0) + 1,
      created_at: "",
      updated_at: "",
      created_by: "",
      updated_by: "",
      booking_cameras: input.cameras.map((c, index) => {
        const unit = demoCatalog.units.find((u) => u.id === c.unit_id)!;
        return {
          id: `${id}-${index}`,
          booking_id: id,
          unit_id: unit.id,
          model_id: unit.model_id,
          model_name: demoCatalog.models.find((m) => m.id === unit.model_id)!
            .name,
          unit_code: unit.code,
          unit_number: unit.number,
          color: unit.color,
          price: c.price,
          blocked_start: addDays(input.start_date, -method.days_before),
          blocked_end: addDays(input.end_date, method.days_after),
          cancelled: input.status === "cancelled",
        };
      }),
      booking_gadgets: input.gadgets,
    };
    if (existing) bookings.splice(bookings.indexOf(existing), 1, booking);
    else bookings.push(booking);
    await route.fulfill({ json: { ok: true, id } });
  });
  await page.route("**/test-booking-status", async (route) => {
    const input = route.request().postDataJSON() as {
      id: string;
      version: number;
      status: Status;
    };
    statusWrites.push(input);
    if (rejectedStatus)
      return route.fulfill({
        json: {
          ok: false,
          code: rejectedStatus,
          error:
            rejectedStatus === "stale"
              ? "มีแอดมินแก้ไขคิวนี้แล้ว กรุณาโหลดคิวล่าสุดก่อนแก้ไข"
              : "กล้องมีคิวทับซ้อน กรุณาตรวจข้อมูลล่าสุด",
        },
      });
    const booking = bookings.find((item) => item.id === input.id)!;
    if (input.version !== booking.version)
      return route.fulfill({
        json: {
          ok: false,
          code: "stale",
          error: "กรุณาโหลดคิวล่าสุดก่อนแก้ไข",
        },
      });
    booking.status = input.status;
    booking.version += 1;
    booking.booking_cameras.forEach((camera) => {
      camera.cancelled = input.status === "cancelled";
    });
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/test-booking-notes", async (route) => {
    const input = route.request().postDataJSON() as {
      id: string;
      version: number;
      notes: string;
    };
    noteWrites.push(input);
    if (rejectNotes)
      return route.fulfill({
        json: { ok: false, error: "บันทึกหมายเหตุไม่สำเร็จ กรุณาลองอีกครั้ง" },
      });
    const booking = bookings.find((item) => item.id === input.id)!;
    if (input.version !== booking.version)
      return route.fulfill({
        json: {
          ok: false,
          code: "stale",
          error: "มีแอดมินแก้ไขคิวนี้แล้ว กรุณาโหลดคิวล่าสุดก่อนแก้ไข",
        },
      });
    booking.notes = input.notes;
    booking.version += 1;
    await route.fulfill({ json: { ok: true, id: booking.id } });
  });
  await page.goto("/test-table");
  await expect(
    page.getByRole("heading", { name: "ตารางคิวเช่ากล้อง" }),
  ).toBeVisible();
  return {
    bookings,
    rejectSave: (value: boolean) => {
      rejectSave = value;
    },
    statusWrites,
    noteWrites,
    rejectNotes: (value: boolean) => {
      rejectNotes = value;
    },
    rejectStatus: (value: "conflict" | "stale" | null) => {
      rejectedStatus = value;
    },
  };
}

test("owner menu places Financial between dashboard and the table with model tabs, scrolling and calendar links", async ({
  page,
}, testInfo) => {
  await page.goto("/demo");
  const links = await page.locator(".sidebar nav .nav-link").allTextContents();
  expect(links.indexOf("Financial")).toBe(links.indexOf("ภาพรวมการเช่า") + 1);
  expect(links.indexOf("ตารางคิว")).toBe(links.indexOf("Financial") + 1);
  await expect(page.locator(".queue-sidebar-toggle")).toHaveCount(0);
  await page.getByRole("link", { name: "ตารางคิว", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/bookings$/);
  await expect(
    page.getByRole("link", { name: "ตารางคิว", exact: true }),
  ).toHaveClass(/active/);
  const sidebar = page.getByRole("region", {
    name: "ตารางคิวเช่ากล้อง",
    exact: true,
  });
  await expect(sidebar).toBeVisible();
  await expect(sidebar.locator(".queue-records th")).toHaveText([
    "รุ่นกล้อง",
    "ชื่อลูกค้า",
    "ที่อยู่",
    "วันใช้กล้อง",
    "วันคืนกล้อง",
    "การจัดส่ง",
    "สถานะ",
    "หมายเหตุ",
  ]);
  await expect(sidebar.locator(".queue-records tbody tr")).toHaveCount(7);
  const first = sidebar.locator(".queue-records tbody tr").first();
  await expect(first.locator(".queue-rental-dates")).toHaveText(/^1 - 2 /);
  await expect(first.locator(".queue-notes textarea")).toHaveValue(
    /ข้อมูลจำลอง/,
  );
  await expect(first.locator(".queue-notes textarea")).not.toHaveAttribute(
    "required",
  );
  await expect(first.getByRole("combobox")).toHaveValue("returned");
  await first.getByRole("combobox").selectOption("booked");
  await expect(page.locator(".notice[role='alert']")).toContainText(
    "โหมดตัวอย่างไม่บันทึกข้อมูล",
  );
  await expect(first.getByRole("combobox")).toHaveValue("returned");
  await expect(sidebar.locator(".queue-records tbody tr")).toHaveCount(7);
  await sidebar.getByRole("tab", { name: /Fujifilm X100V/ }).click();
  await expect(sidebar.locator(".queue-records tbody tr")).toHaveCount(2);
  await expect(sidebar.locator(".queue-records")).not.toContainText("CAN-01");
  await expect(page.getByLabel("กรองรุ่นกล้อง")).toHaveValue(
    demoCatalog.models[1].id,
  );
  await sidebar
    .getByRole("button", { name: /แก้ไขคิว/ })
    .first()
    .click();
  const editor = page.getByRole("dialog", { name: /แก้ไขคิว MQS/ });
  await expect(editor).toBeVisible();
  await expect(
    editor.getByLabel("ชื่อลูกค้า", { exact: false }),
  ).not.toBeEmpty();
  await editor.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole("tab", { name: /ทุกรุ่นกล้อง/ }).click();
  await sidebar.locator(".queue-records").evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    element.scrollTop = element.scrollHeight;
  });
  expect(
    await sidebar.locator(".queue-records").evaluate((el) => el.scrollLeft),
  ).toBeGreaterThan(0);
  await sidebar.screenshot({
    path: `test-results/queue-table-${testInfo.project.name}.png`,
  });
  await sidebar.getByRole("button", { name: "ช่วงถัดไปในตาราง" }).click();
  await expect(sidebar.locator(".queue-records")).toContainText("ยังไม่มีคิว");
  await sidebar.getByRole("button", { name: "ช่วงก่อนหน้าในตาราง" }).click();
  await expect(sidebar.locator(".queue-records tbody tr")).toHaveCount(7);
  await sidebar
    .getByRole("link", { name: /ดูคิว.*ในปฏิทิน/ })
    .first()
    .click();
  await expect(sidebar).not.toBeVisible();
  await expect(page).toHaveURL(/\/demo\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator(".fc-dayGridMonth-view")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("table and calendar create and edit the same queues, including another month and failed saves", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await openIsolatedWorkspace(page);
  const sidebar = page.getByRole("region", {
    name: "ตารางคิวเช่ากล้อง",
    exact: true,
  });
  await sidebar.getByRole("tab", { name: /Canon PowerShot/ }).click();
  await sidebar
    .getByRole("button", { name: "เพิ่มคิวในตาราง", exact: true })
    .click();
  const form = sidebar.getByRole("form", { name: "เพิ่มคิวในตาราง" });
  await expect(form.locator("tbody td")).toHaveCount(8);
  await form.getByLabel("ชื่อลูกค้า", { exact: false }).fill("ลูกค้าจากตาราง");
  await form.getByLabel("เบอร์โทร", { exact: false }).fill("0812345678");
  await form
    .getByLabel("หมายเหตุ", { exact: true })
    .fill("รับกล้องก่อนเที่ยง\nแนบแบตเตอรี่สำรอง");
  await form.getByLabel("วันเริ่มเช่า", { exact: false }).fill("2030-01-10");
  await form.getByLabel("วันสิ้นสุดเช่า", { exact: false }).fill("2030-01-12");
  await form
    .getByLabel("วิธีส่ง", { exact: false })
    .selectOption({ label: "EMS" });
  await form
    .getByLabel("ที่อยู่ / จุดนัดรับ", { exact: false })
    .fill("123 ถนนตัวอย่าง\nกรุงเทพฯ 10100");
  await form
    .getByLabel("กล้องที่ต้องการเช่า", { exact: false })
    .selectOption(demoCatalog.units[0].id);
  await expect(form.getByLabel("ค่าเช่ารวม", { exact: false })).toHaveValue(
    "1200",
  );
  state.rejectSave(true);
  await form.getByRole("button", { name: "บันทึกคิวในตาราง" }).click();
  await expect(form.getByRole("alert")).toContainText("กล้องมีคิวทับซ้อน");
  await expect(form.getByLabel("ชื่อลูกค้า", { exact: false })).toHaveValue(
    "ลูกค้าจากตาราง",
  );
  expect(state.bookings).toHaveLength(0);
  state.rejectSave(false);
  await form.getByRole("button", { name: "บันทึกคิวในตาราง" }).click();
  await expect(form).toHaveCount(0);
  await expect(sidebar.locator(".queue-records")).toContainText(
    "ลูกค้าจากตาราง",
  );
  await expect(sidebar.locator(".queue-rental-dates")).toHaveText(
    "10 - 12 มกราคม 2573",
  );
  await expect(sidebar.locator(".queue-notes textarea")).toHaveValue(
    "รับกล้องก่อนเที่ยง\nแนบแบตเตอรี่สำรอง",
  );
  await expect(sidebar.locator(".queue-records")).toContainText(
    `กำหนดส่ง ${thaiDate("2030-01-08", true)}`,
  );
  expect(
    await sidebar.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await sidebar.screenshot({
    path: `test-results/queue-saved-${testInfo.project.name}.png`,
  });
  await sidebar.getByRole("link", { name: /ดูคิว.*ในปฏิทิน/ }).click();
  await expect(page).toHaveURL(/test-workspace\?date=2030-01-10$/);
  await expect(
    page.locator('.camera-rental[data-start="2030-01-10"]'),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "เพิ่มคิวใหม่", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "เพิ่มคิวเช่ากล้อง" });
  await modal
    .getByLabel("ชื่อลูกค้า", { exact: false })
    .fill("ลูกค้าจากปฏิทิน");
  await modal.getByLabel("เบอร์โทร", { exact: false }).fill("0898765432");
  await modal.getByLabel("วันเริ่มเช่า", { exact: false }).fill("2030-01-20");
  await modal.getByLabel("วันสิ้นสุดเช่า", { exact: false }).fill("2030-01-20");
  await modal
    .locator(".camera-choice")
    .filter({ hasText: "FUJI-01" })
    .getByRole("checkbox")
    .check();
  await modal.getByRole("button", { name: "บันทึกคิว", exact: true }).click();
  await expect(modal).not.toBeVisible();
  await page.goto("/test-table?date=2030-01-20");
  await expect(sidebar.locator(".queue-records")).toContainText(
    "ลูกค้าจากปฏิทิน",
  );
  await sidebar.getByRole("tab", { name: /Fujifilm X100V/ }).click();
  await expect(sidebar.locator(".queue-records tbody tr")).toHaveCount(1);
  await sidebar.getByRole("button", { name: /แก้ไขคิว/ }).click();
  const editor = page.getByRole("dialog", { name: /แก้ไขคิว MQS/ });
  await editor.getByLabel("ชื่อลูกค้า", { exact: false }).fill("แก้ไขจากตาราง");
  await editor.getByRole("button", { name: "บันทึกคิว", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(sidebar.locator(".queue-records")).toContainText(
    "แก้ไขจากตาราง",
  );
  const statusSelect = sidebar.getByRole("combobox", {
    name: /^สถานะคิว MQS-/,
  });
  await statusSelect.selectOption("dispatched");
  await expect(statusSelect).toHaveValue("dispatched");
  expect(state.statusWrites).toHaveLength(1);
  await sidebar.getByRole("link", { name: /ดูคิว.*ในปฏิทิน/ }).click();
  await expect(page.locator(".fc-daygrid-event.event-dispatched")).toHaveCount(
    1,
  );
  await page.locator(".event-dispatched .camera-rental").click();
  await expect(
    page
      .getByRole("dialog", { name: /แก้ไขคิว MQS/ })
      .getByLabel("ชื่อลูกค้า", { exact: false }),
  ).toHaveValue("แก้ไขจากตาราง");
  expect(errors).toEqual([]);
});

test("status dropdown keeps all cameras in a queue consistent and preserves data after rejected writes", async ({
  page,
}) => {
  const state = await openIsolatedWorkspace(page);
  const samples = demoBookings();
  const booking: Booking = {
    ...samples[0],
    status: "cancelled",
    notes: "หมายเหตุเดิม\nเก็บข้อมูลลูกค้าไว้",
    booking_cameras: [
      samples[0].booking_cameras[0],
      samples[1].booking_cameras[0],
    ].map((camera) => ({
      ...camera,
      booking_id: samples[0].id,
      cancelled: true,
      blocked_start: samples[0].booking_cameras[0].blocked_start,
      blocked_end: samples[0].booking_cameras[0].blocked_end,
    })),
  };
  state.bookings.push(booking);
  await page.getByRole("button", { name: "โหลดตารางล่าสุด" }).click();
  await page.getByLabel("กรองสถานะ", { exact: true }).selectOption("all");
  const records = page.locator(".queue-records");
  const selects = records.getByRole("combobox");
  await expect(selects).toHaveCount(2);
  await expect(selects.first()).toHaveValue("cancelled");
  await expect(selects.last()).toHaveValue("cancelled");
  state.rejectStatus("conflict");
  await selects.first().selectOption("booked");
  await expect(page.getByRole("alert")).toContainText("กล้องมีคิวทับซ้อน");
  await expect(selects.first()).toHaveValue("cancelled");
  await expect(selects.last()).toHaveValue("cancelled");
  await expect(records.locator("tbody tr")).toHaveCount(2);
  await expect(records.locator(".queue-notes textarea").first()).toHaveValue(
    booking.notes,
  );
  expect(booking.version).toBe(1);
  state.rejectStatus("stale");
  await selects.first().selectOption("booked");
  await expect(page.getByRole("alert")).toContainText(
    "มีแอดมินแก้ไขคิวนี้แล้ว",
  );
  await expect(selects.first()).toHaveValue("cancelled");
  // Refresh the version after an edit by another admin, then retry safely.
  booking.version += 1;
  state.rejectStatus(null);
  await page
    .getByRole("alert")
    .getByRole("button", { name: "โหลดตารางล่าสุด", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await selects.first().selectOption("booked");
  await expect(selects.first()).toHaveValue("booked");
  await expect(selects.last()).toHaveValue("booked");
  expect(state.statusWrites.at(-1)?.version).toBe(2);
  await selects.last().selectOption("returned");
  await expect(selects.first()).toHaveValue("returned");
  await expect(selects.last()).toHaveValue("returned");
  expect(state.statusWrites.at(-1)?.version).toBe(3);
  expect(booking.version).toBe(4);
  await expect(records.locator(".queue-notes textarea").first()).toHaveValue(
    booking.notes,
  );
  await records
    .getByRole("link", { name: /ดูคิว.*ในปฏิทิน/ })
    .first()
    .click();
  await expect(
    page.locator(".fc-daygrid-event.event-returned").first(),
  ).toBeVisible();
});

test("optional notes can be typed, saved, cleared and retried without losing a draft or another admin's changes", async ({
  page,
}) => {
  const state = await openIsolatedWorkspace(page);
  const samples = demoBookings();
  const booking: Booking = {
    ...samples[0],
    notes: "",
    booking_cameras: [
      samples[0].booking_cameras[0],
      { ...samples[1].booking_cameras[0], booking_id: samples[0].id },
    ],
  };
  state.bookings.push(booking);
  await page.getByRole("button", { name: "โหลดตารางล่าสุด" }).click();
  const notes = page.locator(".queue-records .queue-notes textarea");
  await expect(notes).toHaveCount(2);
  await expect(notes.first()).toHaveValue("");
  await expect(notes.first()).not.toHaveAttribute("required");
  await notes.first().fill("รับกล้องก่อนเที่ยง\nฝากเตรียมแบตเตอรี่");
  await expect(notes.last()).toHaveValue(
    "รับกล้องก่อนเที่ยง\nฝากเตรียมแบตเตอรี่",
  );
  state.rejectNotes(true);
  await page
    .getByRole("button", { name: /^บันทึกหมายเหตุคิว/ })
    .first()
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "บันทึกหมายเหตุไม่สำเร็จ",
  );
  await expect(notes.first()).toHaveValue(
    "รับกล้องก่อนเที่ยง\nฝากเตรียมแบตเตอรี่",
  );
  expect(booking.notes).toBe("");
  state.rejectNotes(false);
  await page
    .getByRole("button", { name: /^บันทึกหมายเหตุคิว/ })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: /^บันทึกหมายเหตุคิว/ }),
  ).toHaveCount(0);
  expect(booking.notes).toBe("รับกล้องก่อนเที่ยง\nฝากเตรียมแบตเตอรี่");
  await page.reload();
  await expect(notes.first()).toHaveValue(booking.notes);
  await notes.first().fill("");
  await page
    .getByRole("button", { name: /^บันทึกหมายเหตุคิว/ })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: /^บันทึกหมายเหตุคิว/ }),
  ).toHaveCount(0);
  await expect(notes.last()).toHaveValue("");
  expect(booking.notes).toBe("");
  // A new server version must not silently replace a typed draft.
  await notes.first().fill("ร่างที่ยังไม่บันทึก");
  booking.notes = "หมายเหตุจากแอดมินอีกคน";
  booking.version += 1;
  await page
    .getByRole("button", { name: /^บันทึกหมายเหตุคิว/ })
    .first()
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "มีแอดมินแก้ไขคิวนี้แล้ว",
  );
  await expect(notes.first()).toHaveValue("ร่างที่ยังไม่บันทึก");
  expect(booking.notes).toBe("หมายเหตุจากแอดมินอีกคน");
  await page
    .getByRole("alert")
    .getByRole("button", { name: "โหลดตารางล่าสุด" })
    .click();
  await page
    .getByRole("button", { name: /^ยกเลิกการแก้หมายเหตุคิว/ })
    .first()
    .click();
  await expect(notes.first()).toHaveValue("หมายเหตุจากแอดมินอีกคน");
  await page
    .locator(".queue-records")
    .getByRole("link", { name: /ดูคิว.*ในปฏิทิน/ })
    .first()
    .click();
  await page.locator(".camera-rental").first().click();
  await expect(
    page.getByRole("dialog").getByLabel("หมายเหตุ", { exact: false }),
  ).toHaveValue("หมายเหตุจากแอดมินอีกคน");
});

test("EMS form saves a barcode and the delivery column manages the independent return timeline", async ({
  page,
}) => {
  const state = await openIsolatedWorkspace(page);
  const shipments: Record<string, unknown>[] = [];
  await page.route("**/api/tracking", async (route) => {
    const command = route.request().postDataJSON();
    if (command.action === "list")
      return route.fulfill({ json: { shipments, configured: true } });
    if (command.action === "save") {
      shipments.push({
        ...command.parcel,
        id: "return",
        revision: 1,
        booking_id: command.target,
        shipment_units: command.parcel.unit_ids.map((unit_id: string) => ({
          unit_id,
        })),
        tracking_status: "pending_acceptance",
      });
      return route.fulfill({ json: { message: "บันทึกแล้ว" } });
    }
    if (command.action === "sync") {
      expect(command.id).toBe("return");
      shipments[0].tracking_status = "delivered";
      return route.fulfill({ json: { message: "อัปเดตแล้ว" } });
    }
    return route.fulfill({
      json: {
        events: [
          {
            event_time: "2026-10-12T07:30:00Z",
            status_code: "501",
            status_description: "นำจ่ายสำเร็จ",
            location: "ปณ.เชียงใหม่",
          },
        ],
      },
    });
  });
  await page
    .getByRole("button", { name: "เพิ่มคิวในตาราง", exact: true })
    .click();
  const form = page.getByRole("form", { name: "เพิ่มคิวในตาราง" });
  await form.getByLabel("ชื่อลูกค้า").fill("ลูกค้าสำหรับทดสอบ");
  await form.getByLabel("เบอร์โทร").fill("0800000000");
  await expect(form.getByText("ข้อมูลติดตามพัสดุ")).toHaveCount(0);
  await form.getByLabel("วิธีส่ง").selectOption({ label: "EMS" });
  await form.getByLabel("ที่อยู่ / จุดนัดรับ").fill("ทดสอบ");
  await form
    .getByLabel("กล้องที่ต้องการเช่า")
    .selectOption(demoCatalog.units[0].id);
  await form.getByLabel("เลขพัสดุขาไป").fill("ex 111 222 333 th");
  await form.getByRole("button", { name: "บันทึกคิวในตาราง" }).click();
  await expect(form).toHaveCount(0);
  expect(
    (state.bookings[0] as Booking & BookingInput).shipments?.[0]
      .tracking_number,
  ).toBe("EX111222333TH");
  await page.getByRole("button", { name: "จัดการพัสดุ" }).click();
  const dialog = page.getByRole("dialog", { name: /EMS/ });
  await dialog.getByLabel("เลขพัสดุขากลับ").fill("ez123456789th");
  await dialog.getByRole("button", { name: "บันทึกเลข" }).last().click();
  await expect(dialog.getByText("รอรับเข้าระบบ")).toBeVisible();
  await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.getByRole("button", { name: "อัปเดตสถานะ", exact: true }).click();
  await expect(page.locator(".ems-cell")).toContainText("นำจ่ายสำเร็จ");
  await page.getByRole("button", { name: "EZ123456789TH" }).click();
  await expect(page.getByRole("dialog")).toContainText("ปณ.เชียงใหม่");
  await expect(page.getByRole("dialog")).toContainText("14:30");
  expect(state.statusWrites).toHaveLength(0);
});

test("a delivered return still needs inspection before tomorrow's pickup", async ({
  page,
}) => {
  await openIsolatedWorkspace(page);
  await page.goto("/test-tracking");
  await page.getByLabel("เฉพาะคิวเสี่ยง").check();
  const row = page.locator(".ems-table tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("พัสดุถึงร้านแล้ว รอตรวจรับ");
  await expect(row).toContainText("คิว MQS-303");
  await expect(row).toContainText("11:30");
  await expect(row).toContainText("กำหนดส่งคืน");
  await row.getByRole("button", { name: "แก้ไขพัสดุ" }).click();
  const editor = page.getByRole("dialog", { name: /EMS/ });
  await editor.getByRole("button", { name: "ดูประวัติพัสดุ" }).last().click();
  const timeline = page.getByRole("dialog", {
    name: "รายละเอียดการส่ง • ขากลับ",
  });
  await expect(timeline).toContainText("EA222222222TH");
  await expect(timeline).toContainText("ร้าน Morii");
  await expect(timeline).toContainText("ที่อยู่ร้านตัวอย่าง กรุงเทพฯ");
  await expect(timeline).not.toContainText("ที่อยู่ตัวอย่าง กรุงเทพฯ");
  await expect(timeline.locator('[aria-current="step"]')).toHaveText(
    "นำจ่ายสำเร็จ",
  );
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: /เพิ่มพัสดุขากลับ/ }).click();
  const extra = editor.locator(".ems-editor").last();
  await expect(extra.getByRole("checkbox")).not.toBeChecked();
  await extra.getByRole("checkbox").check();
  await expect(extra).toContainText("เลือกไว้ในพัสดุขากลับชิ้นอื่นแล้ว");
});

test("tracking dashboard searches and filters scans and shows exception reasons", async ({
  page,
}, info) => {
  await page.goto("/demo/tracking");
  await expect(
    page.getByRole("heading", { name: "ติดตามพัสดุ", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".ems-metrics button")).toHaveCount(7);
  const status = page.getByLabel("สถานะพัสดุ");
  await expect(status.locator("option")).toHaveText([
    "ทุกสถานะ",
    "ยังไม่มีเลขพัสดุ",
    "รับเข้าระบบ",
    "ระหว่างการขนส่ง",
    "อยู่ระหว่างการนำส่งถึงผู้รับ",
    "นำจ่ายสำเร็จ",
    "นำจ่ายไม่สำเร็จ",
    "ไม่พบข้อมูล",
  ]);
  await status.selectOption({ label: "ยังไม่มีเลขพัสดุ" });
  await page.getByLabel("ทิศทาง").selectOption("outbound");
  await page.getByRole("button", { name: "ดูรายละเอียดการส่ง" }).click();
  const pending = page.getByRole("dialog");
  await expect(pending).toContainText("คุณดาว");
  await expect(pending).toContainText("ที่อยู่ตัวอย่าง กรุงเทพฯ");
  await expect(pending.locator(".ems-progress .reached")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByLabel("ทิศทาง").selectOption("");
  await status.selectOption({ label: "ระหว่างการขนส่ง" });
  await expect(page.locator(".ems-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".ems-table")).toContainText("EX123456781TH");
  await expect(page.locator(".ems-table")).toContainText("ผู้รับ คุณฟ้า");
  await page.getByRole("button", { name: "ดูรายละเอียดการส่ง" }).click();
  const details = page.getByRole("dialog", { name: "รายละเอียดการส่ง • ขาไป" });
  await expect(details).toContainText("คุณฟ้า");
  await expect(details).toContainText("ที่อยู่ตัวอย่าง กรุงเทพฯ");
  await expect(details.locator(".ems-progress li")).toHaveCount(4);
  await expect(details.locator('[aria-current="step"]')).toHaveText(
    "ระหว่างขนส่ง",
  );
  await expect(details.locator(".ems-progress .reached")).toHaveCount(2);
  expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: "test-results/delivery-" + info.project.name + ".png",
  });
  await page.keyboard.press("Escape");
  await status.selectOption({ label: "ทุกสถานะ" });
  await page.getByPlaceholder(/เลขพัสดุ ชื่อลูกค้า/).fill("ex123456782th");
  await expect(page.locator(".ems-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".ems-table")).toContainText("ตรวจสอบเหตุขัดข้อง");
  await page.getByRole("button", { name: "ดูรายละเอียดการส่ง" }).click();
  await expect(details.locator('[aria-current="step"]')).toHaveText(
    "นำจ่ายไม่สำเร็จ",
  );
  await page.keyboard.press("Escape");
  await page.getByLabel("ทิศทาง").selectOption("return");
  await expect(page.getByText("ไม่พบรายการพัสดุ")).toBeVisible();
  await page.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await page.getByLabel("เฉพาะพัสดุมีปัญหา").check();
  await expect(page.locator(".ems-table tbody tr")).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/tracking-" + info.project.name + ".png",
    fullPage: true,
  });
});
