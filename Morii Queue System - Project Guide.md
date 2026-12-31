---
title: Morii Queue System — Project Guide
aliases:
  - MQS
  - Morii Project Overview
tags:
  - projects/morii
  - camera-rental
  - nextjs
  - supabase
reviewed: 2026-10-19
---

# Morii Queue System — Project Guide

Morii Queue System (MQS) is an internal web application for a camera rental business. Multiple administrators share one calendar, manage individual cameras, record customer bookings, prepare deliveries, and export rental records.

The interface is in Thai, prices are in Thai baht, and operational dates and appointment times follow **Asia/Bangkok**. It supports desktop and mobile screens.

> [!important] Read this first
> Availability belongs to each **physical camera**, including shipping and return time. A preparation checkbox does **not** change rental status. A Supabase login alone does **not** grant access: the account must also be an active administrator.

## Contents

- [[#1. The most important things to know]]
- [[#2. Main screens]]
- [[#3. Daily workflow]]
- [[#4. Booking and availability rules]]
- [[#5. Access and account management]]
- [[#6. Setup and deployment]]
- [[#7. Technical map]]
- [[#8. Testing and maintenance]]
- [[#9. Current limits and project status]]
- [[#10. Where to look next]]
- [[#11. EMS operations and deployment]]

## 1. The most important things to know

1. **A model and a camera are different.** A model can contain several physical units. Bookings reserve specific units, each with its own unique code, number, and color.
2. **Rental dates include both endpoints.** Renting October 10–12 means three chargeable days.
3. **Availability extends beyond rental dates.** EMS adds shipping buffer days. Pickup and messenger bookings can occupy part or all of the following return day.
4. **Return appointments matter.** For eligible pickup/messenger bookings, the return date is the day after the final rental day. Rebooking that camera on the return day requires the previous return time and the next pickup time.
5. **The database makes the final availability decision.** An apparently free camera can become unavailable while another administrator is booking it. A booking containing several cameras saves completely or fails completely.
6. **Statuses are manual.** Marking preparation complete does not mark a booking dispatched or returned. Administrators must update rental status themselves.
7. **Rental activity and exports use rental start dates.** Financial uses elapsed service days, expense dates and inquiry dates. See the [owner guide](README.md#financial-สำหรับเจ้าของร้าน).
8. **Historical values are saved with bookings.** Changing catalog prices, camera names, or delivery settings does not automatically rewrite old booking records.

## 2. Main screens

| Screen | Route | Purpose |
| --- | --- | --- |
| Calendar — ปฏิทินคิว | `/` | View bookings, check availability, add/edit bookings, and see today's/tomorrow's preparation tasks. |
| Cameras and accessories — กล้องและอุปกรณ์ | `/inventory` | Manage camera models, individual units, rental rates, and accessories. |
| Rental overview — ภาพรวมการเช่า | `/dashboard` | Compare actual rentals, advance bookings, models, and individual camera usage. |
| Financial | `/financial` | Owners can review shop results, record expenses, compare physical cameras and track unfulfilled inquiries. |
| Shipment tracking — ติดตามพัสดุ | `/tracking` | Monitor active EMS parcels, review exceptions and identify cameras due for another handover. |
| Export — ส่งออกข้อมูล | `/export` | Download filtered XLSX or CSV records. |
| Delivery settings — ตั้งค่าการจัดส่ง | `/settings` | Manage delivery methods, buffer days, and address requirements. |
| Administrators — จัดการแอดมิน | `/admins` | Owner-only account creation and access management. |
| Login | `/login` | Sign in using email and password. |
| Setup | `/setup` | Show setup guidance when Supabase configuration is missing. |
| Demo | `/demo` | Explore sample screens when demo mode is enabled. |

The calendar defaults to a month grid and also supports a week grid. Filters include model, individual camera, delivery method, and status. Clicking a date opens a new booking; clicking a camera entry opens its whole booking.

Calendar colors identify individual cameras. Shipping buffer segments use lighter, striped styling. The calendar checks the Bangkok month/year every minute and when the tab becomes active; a month change moves it to the current month.

## 3. Daily workflow

### Prepare the catalog first

1. Add camera models.
2. Add each physical camera under its model, with a unique unit code, number, and color.
3. Add rental rates for the supported durations of each model.
4. Add accessories and confirm delivery methods and buffer days.

Disable catalog items when retiring them so existing booking history remains available.

### Create a booking

1. Select the rental start and end dates.
2. Enter customer name, phone, and any required address.
3. Choose a delivery method and eligible appointment times.
4. Select one or more physical cameras and confirm each camera's rental price.
5. Add accessory quantities and notes if needed.
6. Check conflicts and save.

All cameras in one booking share the same customer, rental dates, and delivery method. Create separate bookings when those details differ. Accessory quantities are recorded, but the system does not reserve accessory stock.

### Prepare and hand over cameras

The calendar page shows **send today / prepare tomorrow** tasks independently of the calendar's selected month and filters.

- Pickup/messenger tasks use the rental start date.
- EMS and other shipping methods use the saved start of the camera's blocked range.
- Cancelled bookings are excluded.
- Each camera has its own preparation checkbox. Completing one camera does not complete the other cameras in the booking.
- Completed tasks stay visible and can be unchecked.
- Editing dates, methods, or appointment times preserves existing cameras' checkboxes. Uncheck them manually if preparation needs repeating; newly added cameras start unchecked.

After handover, change the booking to **ส่งมอบแล้ว**. After the cameras return, change it to **คืนแล้ว**.

### Review activity and export

Dashboard “actual rentals” count **dispatched and returned** bookings. Booked items are shown separately; cancelled bookings are excluded from actual rentals.

A booking containing two cameras of the same model counts as **one model booking and two camera uses**. Each individual camera counts once per booking.

Exports contain one row per camera per booking, with that camera's rental price. They do not repeat a whole-booking total on every row. XLSX separates models into sheets; CSV combines them. Export defaults include all statuses, so choose a status filter when needed.

For Google Sheets, importing XLSX preserves multiple sheets and text formatting for phone numbers. When importing CSV, disable automatic conversion to numbers/dates/formulas to preserve leading zeros. CSV includes a UTF-8 BOM for Thai text, and formula-like text is escaped.

## 4. Booking and availability rules

### Rental days, rates, and shipping buffers

The system recommends a rate only when the model has a rate matching the **exact rental duration**. The rate is the camera's price for that duration, not a daily amount to multiply again. Administrators can edit it. If no matching rate exists, enter the price manually.

Buffer days reserve the camera but do not add chargeable rental days. They are calendar days, including weekends and holidays.

| Delivery method seeded by migrations | Before rental | After rental |
| --- | --- | --- |
| นัดรับ | 0 days | 0 days |
| EMS | 2 days | 2 days |
| แมสจากคอน | 0 days | 0 days |
| แมสจากอ้อม | 0 days | 0 days |

**EMS example:** October 10–12 is a three-day rental, but the camera is blocked October 8–14 inclusive. With those saved buffer settings, its next unblocked day is October 15.

Each booking saves its delivery name, buffer days, and address requirement. Changing delivery settings later does not recalculate existing bookings. Keeping the same delivery method while editing an existing booking preserves its saved settings.

### Next-day returns and consecutive bookings

Pickup/messenger methods with **zero buffer days before and after** support a return appointment on the day after the rental ends. This extra return day does not increase the rental charge.

**Example:** A pickup rental ends October 12 and returns October 13 at 11:00.

| Next booking's pickup | Result for the same camera |
| --- | --- |
| October 13 at 10:59 | Conflict. |
| October 13 at 11:00 | Allowed if no other conflict exists. |
| October 13 at 14:00 | Allowed if no other conflict exists. |
| October 13 with no pickup time | Conflict; both handover times must be known. |

If the previous return time is missing, the whole return day remains unavailable. Overlapping rental days still conflict even if appointment times differ. EMS and buffered methods retain their whole-day shipping rules.

> [!note] Delivery method names affect behavior
> The code recognizes pickup/messenger methods using names containing `นัดรับ`, `แมส`, `เเมส`, `messenger`, or `pickup`. Next-day return support also requires both buffer values to be zero. Check this behavior when naming a custom delivery method.

### Statuses and changes

| Internal status | Thai label | Effect |
| --- | --- | --- |
| `booked` | จองแล้ว | Reserves the camera; counted as an advance booking. |
| `dispatched` | ส่งมอบแล้ว | Reserves the camera; counted as an actual rental. |
| `returned` | คืนแล้ว | Counted as an actual rental; retains the saved reservation interval. |
| `cancelled` | ยกเลิก | Releases availability; keeps booking history. |

Marking a booking returned early does not automatically release its remaining reserved time. Reopening a cancelled booking checks availability again.

Each booking has a version number. If someone else changes it before you save, the system rejects your outdated version. Load the latest booking, review the changes, and reapply your edit.

## 5. Access and account management

The **owner** and **admin** roles both manage rental operations and catalog settings. Only the owner manages administrator access and Financial. The booking forms offer owners a separate inquiry form when a model is unavailable. Closing the form leaves the booking draft intact.

Access requires both a valid Supabase Auth account and an active row in `admin_members`. Public signup should be disabled. Deactivating an administrator blocks subsequent protected reads/writes even if their session still exists. The app cannot deactivate an owner or change owner roles; those changes require Supabase SQL administration.

The owner can create a new account or grant access to an existing Auth account. New accounts created through the app require a password of at least 12 characters. The app does not automatically email credentials; the owner provides them directly. Password recovery currently requires Supabase Auth administration.

If account creation succeeds but membership creation fails, use **add an existing account** with the same email. Do not create the account again.

`SUPABASE_SECRET_KEY` is server-only and is used for owner-authorized Auth account creation and the EMS worker. Never give it a `NEXT_PUBLIC_` prefix or put its value in source control or this note. Without it, an owner can still grant membership to an Auth account created separately in Supabase.

## 6. Setup and deployment

### Run locally

The project specifies **Node.js 22 or newer** and **pnpm 11.25.0**.

```sh
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
```

Copy `.env.example` to `.env.local` and fill in the project's credentials locally:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY=YOUR_SERVER_ONLY_SECRET_KEY
MQS_DEMO_MODE=false
```

```sh
pnpm dev
```

Open `http://localhost:3000`. Missing public Supabase configuration sends the protected workspace to setup guidance. A local `.env.local` file exists in this checkout; its contents were not inspected for this guide.

For a UI preview without Supabase, set `MQS_DEMO_MODE=true` and open `/demo`. Demo data is temporary sample data: it does not save bookings or perform real API exports, and it does not bypass real access controls. Preparation tasks require a real login. `/demo` returns 404 when demo mode is off.

### Initialize Supabase

For a new database, apply migrations in this order:

1. `202610070001_mqs.sql` — base schema, seeded delivery methods, access policies, and booking logic.
2. `202610070002_admin_owner.sql` — owner/admin roles and membership management.
3. `202610100001_camera_preparation.sql` — pickup appointment times and preparation tracking.
4. `202610110001_return_appointment.sql` — return times and consecutive booking checks.
5. `202612310001_ems_tracking.sql` — parcel assignments, immutable scan history, polling controls and RPCs.
6. `202612310002_financial.sql` — owner-only expenses, categories and missed demand. Requires the base schema and owner function. The EMS upgrade is independent.

Use the SQL Editor or the Supabase migration workflow. For an existing database, apply only pending migrations; do not replay the initial schema. Older bookings without return times need those times entered before scheduling consecutive pickup/messenger rentals on their return day.

Disable new-user signup in Supabase, set the Auth Site URL, and create the first Auth account. Assign the first owner explicitly in the SQL Editor, replacing the example email and display name:

```sql
insert into public.admin_members (user_id, display_name, active, role)
select id, 'Owner name', true, 'owner'
from auth.users
where lower(email) = lower('owner@example.com')
on conflict (user_id)
do update set display_name = excluded.display_name,
              active = true,
              role = 'owner';
```

Confirm that the email matched an Auth user and that an owner row exists. Then log in and populate the catalog. Migrations do not insert real customers or sample bookings.

### Deploy for the team

The documented hosting arrangement is **GitHub for code, Vercel for the web app, and Supabase for Auth/data**.

- Use Node.js 22, `pnpm install --frozen-lockfile`, and `pnpm build` in Vercel.
- Configure the environment variables in the deployment environment and disable demo mode for production.
- Use separate Supabase projects for preview and production.
- Apply migrations and create administrator membership in each environment.
- Set Supabase's Auth Site URL to the deployed URL. Rebuild after changing `NEXT_PUBLIC_*` values.
- Verify real login, bookings, conflicting bookings from two accounts, preparation updates, reports, and exports before relying on production.

Share the deployed HTTPS URL with the team. `localhost` and `127.0.0.1` only point to the machine opening the link.

## 7. Technical map

| Technology | Role in this project |
| --- | --- |
| Next.js 16 App Router, React 19, TypeScript | Pages, forms, Server Actions, and API routes. |
| Tailwind CSS 4 | Styling with a white/pink theme. |
| Supabase PostgreSQL + Auth | Persistent records, login, access rules, and transactional booking operations. |
| FullCalendar | Month/week calendar display. |
| Zod | Input validation. |
| ExcelJS | XLSX file generation. |
| Vitest + PGlite + PostgreSQL | Domain, database, permissions, and concurrency tests. |
| Playwright | Browser tests for desktop and mobile. |

### How data moves

1. The browser requests a protected page or API.
2. Server code checks the Supabase user and active administrator membership.
3. Reads use the user's Supabase context and database access policies.
4. Booking writes use PostgreSQL functions that validate access, versions, and availability inside a transaction.
5. The UI refreshes after changes and when the tab becomes active. Calendar and preparation data also refresh every minute while visible.

This is refresh-based synchronization, not a Supabase Realtime subscription. Database checks still protect against booking conflicts between refreshes.

### Main database tables

| Table | Stores |
| --- | --- |
| `admin_members` | User membership, display name, role, and active flag. |
| `camera_models` | Camera model names. |
| `camera_units` | Physical cameras and their model/code/number/color. |
| `rental_rates` | Model prices by exact rental duration. |
| `gadgets` | Accessory catalog. |
| `delivery_methods` | Delivery rules, buffer days, and address requirements. |
| `bookings` | Customer, dates, saved delivery rules, appointments, status, version, and audit fields. |
| `booking_cameras` | Reserved units, saved camera details/prices, blocked dates, and preparation flags. |
| `expense_categories` | Ten initial categories. Deactivate a category to retain its history. |
| `expenses` | General or single-unit costs. Only active records contribute to totals. |
| `lost_demands` | Inquiries by date with a catalog model or custom name, reason, quantity, requested dates and optional total estimate. |
| `booking_gadgets` | Accessory quantities for each booking. |

There is no separate customer table in the current schema; customer contact details are stored on bookings. Rental days use PostgreSQL `date`, appointment times use local `time without time zone`, and audit timestamps use `timestamptz`.

### Safeguards that matter when changing code

- `src/lib/financial/data.ts` reads paged assignments overlapping the service window using the owner's session. The report omits customer details. Keep `requireOwner` on the page and action, and `is_owner()` policies on all three tables. The audit trigger stamps users and timestamps. Repeated creates reuse the form's UUID. Voids are final.
- `src/lib/financial/revenue.ts` splits each dispatched or returned unit price into integer satang over inclusive service days, assigning spare satang to earlier days before clipping at today in Bangkok and the selected window. Exclude cancelled assignments and all buffers. The current booking version determines historical results.
- Shop profit deducts all expenses once. Unit profit deducts only that unit's expenses. Unknown estimates stay blank. Missed inquiries have no effect on availability or earnings. Test the temporary demo at `/demo/financial` and verify real permissions against a separate preview database before release.

- **Row Level Security (RLS)** restricts database access to authorized users.
- Booking tables do not accept direct client writes. Use `save_booking`, `set_booking_status`, and `set_camera_preparation` rather than bypassing their checks.
- A PostgreSQL exclusion constraint prevents overlapping whole-day camera reservations. Camera row locks and additional interval checks protect return-time handovers.
- Version checks reject outdated edits. Transactions prevent partial multi-camera bookings.
- Booking records retain saved camera details, prices, and delivery rules for historical consistency.
- Protected data responses use private/no-store caching controls. Ordinary rental data access does not use the privileged Auth-admin client.
- Reads are paginated to avoid silently truncating reports at Supabase's default row limit.

Main API endpoints are `GET /api/bookings` for calendar/report data or a booking ID, `GET /api/export` for downloads, and `GET`/`PATCH /api/preparation` for tasks and completion updates. Booking/catalog writes also use Server Actions rather than a general public REST interface.

## 8. Testing and maintenance

Available checks:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

Tests cover date math, shipping buffers, return appointments, validation, calendar layout, statistics, exports, database transactions, permissions, owner actions, preparation updates, and browser workflows.

`concurrency.test.ts` needs `MQS_TEST_DATABASE_URL` pointing to an **empty, disposable PostgreSQL database**. It is skipped when that variable is absent. PGlite tests do not replace the separate two-connection concurrency test.

Browser tests use demo mode; run them without real Supabase credentials in the test environment. On Windows, `PLAYWRIGHT_CHANNEL=msedge` can use an installed Edge browser. The GitHub Actions workflow provisions PostgreSQL and runs typecheck, lint, tests, build, and browser checks.

> [!note] Next.js development instruction
> Before modifying application code, read the relevant installed guide under `node_modules/next/dist/docs/`, as required by `AGENTS.md`. This project explicitly warns against assuming older Next.js conventions. `src/proxy.ts` handles Supabase session refresh.

The commands above document the project's checks; they were not executed for this documentation-only review.

## 9. Current limits and project status

The current scope does not include customer self-booking, online payments, deposits, shipping-charge accounting, discounts, accessory rental charges, accessory stock reservation, or automatic Google Sheets synchronization. Dashboard “actual rental” figures reflect booking statuses, not verified payment collection.

As reviewed on **October 19, 2026**:

- The local project contains application code, four database migrations, automated tests, and a CI workflow.
- A Git remote is configured for [Jazerz/Morri_Queue_System-MQS-](https://github.com/Jazerz/Morri_Queue_System-MQS-).
- The README still says a GitHub remote has not been set up; that statement is outdated for this checkout.
- Live Supabase migration state, deployed Vercel configuration, and production readiness were not verified. Source code and configuration files alone do not confirm deployment health.

## 10. Where to look next

These paths refer to the source repository; this note remains readable when copied into Obsidian on its own.

| Question | Start here |
| --- | --- |
| How do I set up or deploy the app? | `README.md`, `.env.example` |
| What are the intended product rules? | `project.md` |
| How are booking dates and return handovers calculated? | `src/lib/dates.ts`, `src/lib/booking-availability.ts` |
| Where is the final conflict protection? | `supabase/migrations/`, especially the return-appointment migration |
| How do forms save and validate? | `src/components/booking-form.tsx`, `src/app/actions.ts`, `src/lib/validation.ts` |
| How do preparation tasks work? | `src/lib/preparation.ts`, `src/components/preparation-dashboard.tsx`, `src/app/api/preparation/route.ts` |
| How are access and owners checked? | `src/lib/auth.ts`, `src/app/admin-actions.ts`, owner migration |
| How are reports and exports calculated? | `src/lib/statistics.ts`, `src/lib/export.ts`, `src/lib/data.ts` |
| Where do I change the calendar? | `src/components/calendar-view.tsx`, `src/lib/calendar-layout.ts`, `src/lib/calendar-colors.ts` |
| Which development rules apply? | `AGENTS.md`, `CLAUDE.md`, installed Next.js guides |

### Quick troubleshooting

| Symptom | First thing to check |
| --- | --- |
| Workspace redirects to setup | Public Supabase URL and publishable key. |
| Login fails or access is denied | Auth account, password, and active `admin_members` row. |
| Owner cannot create a new account | Server-only secret key; if the Auth account already exists, grant existing-account access. |
| Camera appears free but save conflicts | Shipping buffers, next-day return time, the next pickup time, and another administrator's latest booking. |
| Edit is rejected as outdated | Reload the latest booking before saving again. |
| Preparation stays checked after rescheduling | Existing camera flags are preserved; uncheck if preparation must repeat. |
| Dashboard total differs from calendar | Report start-date filtering and actual-rental status rules. |
| Demo URL gives 404 | `MQS_DEMO_MODE` must equal `true` for demo access. |

*Prepared from the local README, project specification, configuration, application source, SQL migrations, and test definitions. No credentials or customer records are included.*

## 11. EMS operations and deployment

### Shop workflow

Choose EMS in either booking form. A new rental can omit both numbers. Each number entered on creation covers all selected cameras. For separate boxes, leave the number blank and use **จัดการพัสดุ** in the delivery column after saving. Select the physical units in each box, then use **บันทึกเลข** for each shipment. Repeat independently for the return. Update assignments after changing the camera list. The editor works against the saved booking. Changing a number archives the previous shipment and its timeline. Changing the delivery method hides tracking and suspends polling. Reverting to EMS restores access.

Open the barcode for the latest-first history in Bangkok time. Refresh one parcel there or in the booking table. **อัปเดตสถานะทั้งหมด** includes eligible active parcels across filters. Delivery to the shop means inspection is pending. Check the camera, accessories and condition before manually marking the booking returned. Shipment writes never change rental state, availability or preparation.

### Counts and warnings

The dashboard covers booked and dispatched EMS rentals. Completed and cancelled rentals remain accessible via booking records. Filters apply to rows, with dates based on rental start. Summary cards cover the whole active set. They can overlap.

- Waiting counts distinct bookings with at least one unassigned camera in either direction. Cameras missing a number are grouped by booking and direction.
- Each moving card counts distinct parcels in that direction with accepted, transit, destination office or delivery-in-progress status. Both delivered cards count distinct delivered parcels by direction.
- Problems count parcels with an unsuccessful attempt, return to sender, cancellation/withdrawal code, explicit empty result or sync error. A failed lookup retains its last good state and can count in another card as well.
- Critical counts distinct bookings whose next dispatch is at risk. For each physical unit, use the next active booking's saved blocked start or the start date and time for pickup/messenger. Cancelled cameras and bookings are excluded. Warn within two calendar days, escalating within one day, including delivered returns still awaiting inspection. The existing scheduling functions continue to enforce next-day appointments.
- Operational assumptions in `src/lib/tracking-dashboard.ts` are adjustable. Warn one day before rental if arrival is unconfirmed, after the assumed return posting day (end plus one), after the saved return buffer, or after 48 hours without a scan (creation time if none). Dates are Bangkok calendar dates. These are shop reminders, never provider arrival estimates.

### Database and permissions

Read-only inspection of `itapvhwxufnlhuomdhit` found nine application tables with RLS, booking camera and auth relationships, owner/admin roles, preparation flags, appointment fields and the existing booking RPCs. These match the dependencies of the first four local migrations. Remote migration history was empty. Do not infer a fresh database from that history. Recheck dependencies, back up and obtain release approval before applying only the new EMS migration on that database. Keep `mqs_private` outside exposed API schemas.

- `booking_shipments` stores direction, original and normalized state, successful check time, error/backoff, revision and audit fields. The partial unique index prevents simultaneous reuse of an active barcode. `shipment_units` references stable physical camera IDs because booking saves can rebuild camera rows. `shipment_events` deduplicates timestamp, code and location per shipment.
- Active members read via RLS. The authenticated `save_shipment` RPC locks the booking and validates its version, membership, direction, assigned units and revision. `save_booking_with_shipments` wraps the existing booking transaction. A failed parcel write rolls back the booking too. No browser role writes these tables directly.
- `POST /api/tracking` accepts validated list, history, save and sync commands after admin verification. Refresh takes a shipment ID or the whole eligible set. Only the server worker runs `claim_tracking` and `finish_tracking`. The RLS-protected `tracking_control` singleton shares the daily counter and two-minute lease across instances. Expired results are rejected. Older snapshots cannot replace a newer scan. A failed call updates only error and retry metadata. Cold starts may require a new access token.

### Thailand Post configuration

[Register](https://track.thailandpost.co.th/register), sign in and generate a REST token key under the developer menu. Follow the [official guide](https://track.thailandpost.co.th/developerGuide). Set secrets through Vercel environment settings or local ignored environment files. Keep production and preview credentials isolated. The linked project `morri-queue-system-mqs` uses Next.js on Node 24.x. Inspection found the Supabase variables in production and only demo mode for preview. No tracking settings were present. Use a separate test Supabase database for authenticated preview tests.

| Variable | Use |
|---|---|
| `THAILAND_POST_API_TOKEN` | Private REST key. Without this or the Supabase secret the UI still saves and reads cached tracking data. |
| `SUPABASE_SECRET_KEY` | Server worker and Auth administration only. Retain the existing public Supabase URL and publishable key. |
| `TRACKING_DAILY_LIMIT` | Local ceiling of 1–10,000 barcode lookups per Bangkok day, default 1,000. Lower it to the confirmed allowance. |
| `TRACKING_CRON_SECRET` | Random secret of at least 32 characters shared with the authorized scheduler only. |
| `TRACKING_AUTO_SYNC_ENABLED` | Defaults to false. Set true only after verifying terms, limits, costs and the worker in staging. |

The server POSTs to `https://trackapi.thailandpost.co.th/post/api/v1/authenticate/token` using Token authorization, then to `/post/api/v1/track` with the issued token, Thai language, all statuses and a barcode array. The guide describes a one-month lifetime. The worker uses the actual expiry, refreshes one minute early and retries once after 401/403. Each request times out after eight seconds. It discards signatures, names, contacts and unrelated fields. The supported domestic EMS subset is E plus a letter, nine digits and TH. Confirm actual account formats before broadening validation.

| Provider code | Display meaning |
|---|---|
| No number / saved without scans | Waiting for number / awaiting acceptance |
| 101, 102–103 | Pre-advice, then acceptance |
| 201–202, 204–205, 208, 211–220 | Transit or processing |
| 206 | Postal office arrival, displayed as destination stage. The scan alone cannot establish final delivery. |
| 301–303 | Delivery in progress |
| 304, 401, 402 | Delivery exception |
| 203, 501 | Return to sender, delivered |
| 104, 209, 210 | Other status with cancellation warning |
| 901 | Financial notification retained in history, previous shipping scan preferred |
| Empty array / unrecognized code | No information / other status. Missing or malformed data triggers a sync error. |

The guide states a maximum of 1,000 numbers per lookup and 15 requests per three seconds, with a 30-second block. The listed general and organizational allowances of 1,000 and 10,000 per day are labeled subscriptions. REST polling charges, commercial use rights and the applicable account quota still require confirmation. The app reserves each lookup, including failed attempts, and honors lower returned limits and higher counts from `track_count`. One run handles up to 1,000 numbers or the remaining daily allowance, oldest checks first. Run again for any remaining eligible parcels. Leave quota for other applications using the account. Webhooks exist but require subscriptions and a receiving endpoint. MQS uses polling.

### Optional hourly schedule

[Vercel Hobby cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) permits daily execution only. No Vercel cron is registered. The inspected Supabase project had Vault installed, with Cron and pg_net available but disabled. Confirm allowances, commercial terms and approval before enabling any recurring infrastructure.

1. In an isolated environment, deploy the migration and app, keep demo off, and verify both directions, a correction, an inactive admin and a known test barcode. Check provider counts and timestamps against the official site. Never use customer data in automated tests.
2. Configure the two cron variables in Vercel and redeploy. Enable [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) and pg_net. In [Vault](https://supabase.com/docs/guides/functions/schedule-functions) create `mqs_tracking_url` for the exact trusted HTTPS origin plus `/api/tracking/cron` and `mqs_tracking_secret` for the matching secret. Restrict Vault writes to trusted operators.
3. Run [the optional job](supabase/optional/tracking_hourly.sql) separately as postgres. It sends a bearer-authenticated POST at minute seven of every hour. Verify Cron history, the HTTP response in pg_net and last successful checks in MQS. A queued HTTP request alone does not prove delivery. Disable with `cron.unschedule('mqs-ems-hourly')` and redeploy with the flag false.
4. Routine updates skip archived numbers, non-EMS, closed rentals, delivered, withdrawn and returned-to-sender parcels. Manual single refresh can recheck terminal scans. Allow 30 seconds between successful checks of one parcel. A global three-second guard prevents bursts. Failures defer eligibility by 1, 2, 4 minutes up to 256 minutes. The next eligible manual or scheduled run retries. For throttling, wait at least 30 seconds or the indicated delay. Check credentials after authentication errors, and reload after stale edits.

### Local verification

Vitest uses PGlite and mocked fetch. Playwright uses controlled demo data and an isolated booking harness. To run on Windows against a completed local build, use `MQS_TEST_BUILD=true` and `PLAYWRIGHT_CHANNEL=chrome` with the existing E2E command. This uses localhost port 3100. The optional PostgreSQL concurrency test requires its own empty, disposable `MQS_TEST_DATABASE_URL`. Do not point it at an existing database.
