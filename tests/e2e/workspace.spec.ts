import { test, expect } from "@playwright/test";

test("overlapping cameras keep their rental start visible on the 15th", async ({
  page,
}, testInfo) => {
  await page.goto("/demo");
  await expect(page).toHaveTitle(/Morii/);
  const target = page.locator(
    '.fc-daygrid-event.event-booked[title^="Canon PowerShot G7 X II · 01"] .camera-rental',
  );
  const startCell = page.locator(
    '.fc-daygrid-day:not(.fc-day-other)[data-date$="-15"]',
  );
  const startDate = await startCell.getAttribute("data-date");
  // Start with one camera, then include the second camera and shipping buffers.
  await page
    .getByLabel("กรองกล้อง", { exact: true })
    .selectOption({ label: "CAN-01 · ดำ" });
  await expect(target.first()).toBeVisible();
  const unitColor = await target
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  const firstLeft = (await target.first().boundingBox())!.x;
  await page.getByLabel("กรองกล้อง", { exact: true }).selectOption("");
  await expect(page.locator(".fc-daygrid-more-link")).toHaveCount(0);
  await expect(target.first()).toBeVisible();
  expect(
    await target.first().evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe(unitColor);
  const colors = await page
    .locator(".camera-period.event-camera")
    .evaluateAll((events) =>
      events.map((event) => {
        const style = getComputedStyle(event);
        return {
          unit: (event as HTMLElement).dataset.unitId!,
          buffer: event.classList.contains("event-buffer"),
          background: style.backgroundColor,
          border: style.borderLeftColor,
          text: style.color,
        };
      }),
    );
  const rentals = colors.filter((c) => !c.buffer);
  const unitIds = [...new Set(rentals.map((c) => c.unit))];
  expect(unitIds.length).toBeGreaterThan(2);
  const rentalColors = unitIds.map((id) => {
    const unitRentals = rentals.filter((c) => c.unit === id);
    expect(new Set(unitRentals.map((c) => c.background)).size).toBe(1);
    return unitRentals[0].background;
  });
  expect(new Set(rentalColors).size).toBe(unitIds.length);
  for (const buffer of colors.filter((c) => c.buffer)) {
    const rental = rentals.find((c) => c.unit === buffer.unit)!;
    expect(buffer.border).toBe(rental.border);
    expect(buffer.text).toBe(rental.text);
    const brightness = (color: string) =>
      color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
        .reduce((a, b) => a + b, 0);
    expect(brightness(buffer.background)).toBeGreaterThan(
      brightness(rental.background),
    );
  }
  const crowdedLeft = (await target.first().boundingBox())!.x;
  const cell = (await startCell.boundingBox())!;
  expect(Math.abs(crowdedLeft - firstLeft)).toBeLessThan(3);
  expect(crowdedLeft).toBeGreaterThanOrEqual(cell.x);
  expect(crowdedLeft).toBeLessThan(cell.x + 12);
  // The three periods must keep one shared lane and their true date columns.
  const checkLanes = async () => {
    const weeks = await page
      .locator(".fc-daygrid-body > table > tbody > tr")
      .evaluateAll((rows) =>
        rows.map((row) =>
          Array.from(row.querySelectorAll<HTMLElement>(".camera-lane")).map(
            (lane) => ({
              blockedStart: lane.dataset.blockedStart!,
              y: lane.getBoundingClientRect().y,
              periods: Array.from(
                lane.querySelectorAll<HTMLElement>(".camera-period"),
              ).map((part) => {
                const rect = part.getBoundingClientRect();
                const first = row
                  .querySelector(`[data-date="${part.dataset.start}"]`)!
                  .getBoundingClientRect();
                const last = row
                  .querySelector(`[data-date="${part.dataset.end}"]`)!
                  .getBoundingClientRect();
                return {
                  center: rect.y + rect.height / 2,
                  left: rect.x,
                  right: rect.right,
                  start: first.x,
                  end: last.right,
                };
              }),
            }),
          ),
        ),
      );
    for (const lanes of weeks) {
      for (const lane of lanes) {
        for (const part of lane.periods) {
          expect(Math.abs(part.center - lane.periods[0].center)).toBeLessThan(
            1,
          );
          expect(Math.abs(part.left - part.start)).toBeLessThan(5);
          expect(Math.abs(part.right - part.end)).toBeLessThan(5);
        }
        for (const other of lanes) {
          if (other.blockedStart < lane.blockedStart)
            expect(other.y).toBeLessThan(lane.y);
        }
      }
    }
  };
  await checkLanes();
  await target.first().click();
  await expect(page.getByLabel("วันเริ่มเช่า", { exact: false })).toHaveValue(
    startDate!,
  );
  await expect(page.getByLabel("วันสิ้นสุดเช่า", { exact: false })).toHaveValue(
    startDate!.replace(/15$/, "17"),
  );
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.screenshot({
    path: `test-results/overlap-${testInfo.project.name}.png`,
    fullPage: true,
  });
  // Reserving the lane must not intercept clicks on its empty date cells.
  // Use the one-day rental, which has a free cell three days to either
  // side. Pick the side in this same Monday–Sunday row, even across months.
  const shortRental = page
    .locator(
      '.fc-daygrid-event.event-booked[title^="Canon PowerShot G7 X II · 02"] .camera-rental',
    )
    .first();
  const weekday = new Date(startDate! + "T00:00:00Z").getUTCDay();
  const emptyDate = startDate!.replace(
    /15$/,
    weekday >= 1 && weekday <= 3 ? "18" : "12",
  );
  await shortRental.scrollIntoViewIfNeeded();
  const emptyCell = await page
    .locator(`[data-date="${emptyDate}"]`)
    .boundingBox();
  const laneRect = (await shortRental.boundingBox())!;
  await page.mouse.click(
    emptyCell!.x + emptyCell!.width / 2,
    laneRect.y + laneRect.height / 2,
  );
  await expect(page.getByLabel("วันเริ่มเช่า", { exact: false })).toHaveValue(
    emptyDate,
  );
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.getByRole("button", { name: "สัปดาห์", exact: true }).click();
  await expect(page.locator(".fc-dayGridWeek-view")).toBeVisible();
  // The current week may be empty later in the month. Navigate to the rental
  // under test so these assertions always exercise actual camera lanes.
  for (let step = 0; step < 6; step++) {
    if (await page.locator(`.fc-daygrid-day[data-date="${startDate}"]`).count())
      break;
    const firstDay = await page
      .locator(".fc-daygrid-day")
      .first()
      .getAttribute("data-date");
    await page
      .getByRole("button", {
        name: firstDay! > startDate! ? "ก่อนหน้า" : "ถัดไป",
        exact: true,
      })
      .click();
  }
  await expect(
    page.locator(`.fc-daygrid-day[data-date="${startDate}"]`),
  ).toBeVisible();
  await checkLanes();
  const buffer = page.locator(".camera-period.event-buffer").first();
  await expect(buffer).toBeVisible();
  await buffer.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.locator(".camera-lane").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await checkLanes();
});

test("login entry and owner management preview", async ({ page }, testInfo) => {
  await page.goto("/demo");
  await page.getByRole("link", { name: "เข้าสู่ระบบแอดมิน" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("อีเมล", { exact: true })).toBeVisible();
  await expect(page.getByLabel("รหัสผ่าน", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: `test-results/login-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.goto("/demo");
  await page.getByRole("link", { name: "จัดการแอดมิน" }).click();
  await expect(
    page.getByRole("heading", { name: "จัดการแอดมิน" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "ปิดสิทธิ์" })).toHaveCount(1);
  await page.getByLabel("ชื่อแอดมิน").fill("Test Admin");
  await page.getByLabel("อีเมล", { exact: true }).fill("test@example.com");
  await page.getByLabel("รหัสผ่านเริ่มต้น").fill("Example-password-123");
  await page.getByRole("button", { name: "เพิ่มแอดมิน", exact: true }).click();
  await expect(page.locator(".notice[role='alert']")).toContainText(
    "หน้าตัวอย่างเท่านั้น",
  );
  await page.getByLabel("ประเภทบัญชี").selectOption("existing");
  await expect(page.getByLabel("รหัสผ่านเริ่มต้น")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: `test-results/admins-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("calendar filters, editing, navigation and mobile layout", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: "ปฏิทินคิวเช่ากล้อง" }),
  ).toBeVisible();
  await expect(page.locator(".fc")).toBeVisible();
  await expect(page.locator(".fc-dayGridMonth-view")).toBeVisible();
  if (testInfo.project.name === "desktop") {
    await expect(page.locator(".event-lines strong").first()).toBeVisible();
    expect(
      await page
        .locator(".event-lines strong")
        .first()
        .evaluate((el) => getComputedStyle(el).color),
    ).not.toBe("rgb(255, 255, 255)");
  }
  await page.screenshot({
    path: `test-results/initial-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page
    .getByLabel("กรองรุ่นกล้อง")
    .selectOption({ label: "Fujifilm X100V" });
  await expect(page.locator(".fc-daygrid-event").first()).toContainText(
    "Fujifilm",
  );
  await expect(
    page.locator(".fc-daygrid-event").filter({ hasText: "Canon" }),
  ).toHaveCount(0);
  await page.locator(".camera-period").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("ชื่อลูกค้า", { exact: false })).not.toBeEmpty();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.getByLabel("กรองรุ่นกล้อง").selectOption("");
  await page.getByRole("button", { name: "เพิ่มคิวใหม่" }).click();
  await page.getByLabel("ชื่อลูกค้า", { exact: false }).fill("ลูกค้าทดสอบ");
  await page.getByLabel("เบอร์โทร", { exact: false }).fill("0812345678");
  await page.getByLabel("วันเริ่มเช่า", { exact: false }).fill("2030-01-10");
  await page.getByLabel("วันสิ้นสุดเช่า", { exact: false }).fill("2030-01-12");
  await page
    .getByLabel("วิธีส่ง", { exact: false })
    .last()
    .selectOption({ label: "EMS" });
  await expect(page.locator(".range-note")).toContainText("ก่อน 2 / หลัง 2");
  await page.locator(".camera-choice").first().getByRole("checkbox").check();
  await expect(page.locator(".price-input input")).toHaveValue("1200");
  expect(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/form-${testInfo.project.name}.png`,
  });
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/calendar-${testInfo.project.name}.png`,
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("catalog, settings, dashboard and export remain usable", async ({
  page,
}) => {
  await page.goto("/demo/inventory");
  await expect(
    page.getByRole("heading", { name: "กล้องและอุปกรณ์" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "เพิ่มรุ่นกล้อง", exact: true })
    .click();
  const editor = page.getByRole("dialog");
  const upload = editor.getByRole("button", { name: "อัปโหลดรูปภาพ" });
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    upload.click(),
  ]);
  await chooser.setFiles({
    name: "camera.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  const preview = editor.getByRole("img", { name: "ตัวอย่างรูปกล้อง" });
  await expect(preview).toBeVisible();
  await expect
    .poll(() =>
      preview.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1);
  await editor.getByRole("button", { name: "ล้างรูปที่เลือก" }).click();
  await expect(preview).toHaveCount(0);
  await expect(upload).toBeVisible();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.goto("/demo/settings");
  await expect(
    page.getByRole("heading", { name: "EMS", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "แก้ไข EMS", exact: true }).click();
  await expect(page.getByLabel("เผื่อก่อนเช่า (วัน)")).toHaveValue("2");
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await page.goto("/demo/dashboard");
  await expect(
    page.getByRole("heading", { name: "กล้องยอดนิยม" }),
  ).toBeVisible();
  await expect(page.locator(".chart-row").first()).toBeVisible();
  await page.goto("/demo/export");
  await page.getByRole("button", { name: /CSV document/ }).click();
  await expect(
    page.getByRole("button", { name: /CSV document/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("unconfigured protected routes and APIs do not leak demo data", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.goto("/financial?tab=expenses");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.locator(".financial")).toHaveCount(0);
  const bookings = await request.get(
    "/api/bookings?start=2026-10-01&end=2026-10-31",
  );
  expect(bookings.status()).toBe(503);
  const exported = await request.get(
    "/api/export?format=csv&start=2026-10-01&end=2026-10-31",
  );
  expect(exported.status()).toBe(503);
  const tracking = await request.post("/api/tracking", {
    data: { action: "sync", id: null },
  });
  expect(tracking.status()).toBe(503);
  expect((await request.post("/api/tracking/cron")).status()).toBe(401);
});
test("calendar rolls into new Bangkok month and year", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-31T16:59:30Z") });
  await page.goto("/demo");
  await expect(page.locator(".calendar-navigation h2")).toContainText(
    "ธันวาคม",
  );
  await page.clock.fastForward(61_000);
  await expect(page.locator(".calendar-navigation h2")).toContainText("มกราคม");
});
