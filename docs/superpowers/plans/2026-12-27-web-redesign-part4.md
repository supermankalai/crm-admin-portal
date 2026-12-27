# Web redesign part 4 (Setup and everything else) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setup hub, notifications, deletion requests, sign-in, public and platform-admin pages in
the new style.

**Architecture:** Status words, usage meters and the billing period line come from pure helpers
(`packages/shared/src/domain/status-views.ts`, `plan-limits.ts`, unit tested). Pages keep their
services and permission guards and change only markup, using the shared `Panel`, `FigureStrip`,
`Segmented` and `StatusDot`.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Radix, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-web-redesign-part4-design.md`

## Global Constraints

- Run vitest from `C:\superkalai\crm-admin-portal` (uppercase C) in PowerShell.
- Page files export only `default`, `metadata` and route config.
- Never run `db:seed`; never modify dev DB rows; don't run e2e (it writes to the dev DB).
- Write guards unchanged: every `ctx.access.writable && !ctx.supportSessionId`, `readOnly`,
  `canWrite`, `canInvite` and permission check stays; no write control renders where it didn't.
- Status = dot + words; no `Badge` for status on restyled pages; no "—" for missing values; no
  " · " meta lines; no all-caps labels; links `font-medium underline-offset-4 hover:underline`.
- Colours only from tokens (`text-good-text`, `text-warn-text`, `text-bad-text`, `bg-good`,
  `bg-warn`, `bg-bad`, `border-warn/40`, `bg-warn/5`, `bg-[var(--hero)]`); no raw amber/emerald/red.
- Panels `rounded-[22px] border bg-card shadow-card`; grids holding tables use `grid-cols-1`/`min-w-0`.
- Animations ≤ 480 ms; reduced motion respected.
- Keep every text the e2e specs look for, or update the spec in the same commit.

## Review Focus

1. Read-only gyms and support sessions: no invite, revoke, role, remove, profile save, shift,
   client, location, hours, branding, device, Razorpay or deletion control renders; notifications can
   be marked read on a read-only gym but not in a support session.
2. Settings sections hidden by plan or permission stay hidden (Devices needs biometric devices,
   Online payments needs `payments.online.manage`), and an unknown `?tab=` shows Gym profile.
3. Usage at or over the limit, and a limit of 0, show a full meter and "limit reached" (no NaN width).
4. A trainer opening their own staff page (no `staff.view`) gets no Staff back link and can edit only
   their own profile; a removed staff member shows "Removed" and no write controls.
5. Sign-in keeps `?notice=` and `?callbackUrl=`; Choose a gym with no gyms still offers "Request a
   new gym"; the platform admin card shows only for platform admins.

---

### Task 1: Status views, usage meters, Plan & billing, Audit log

**Files:**
- Create: `packages/shared/src/domain/status-views.ts`, `tests/unit/web-setup.test.ts`
- Modify: `packages/shared/src/domain/plan-limits.ts` (add `usageSummary`)
- Modify: `src/components/status-badges.tsx` (dots instead of badges), `src/app/g/[gymSlug]/billing/page.tsx`, `src/app/g/[gymSlug]/audit/page.tsx`

**Interfaces:**
- `humanizeEnum(value: string): string` — `"PAST_DUE"` → `"Past due"`.
- `gymStatusView(status: string): { label: string; tone: RowTone }` — ACTIVE good, TRIAL info
  ("Trial"), SUSPENDED warn, CANCELLED bad, unknown neutral with `humanizeEnum`.
- `subscriptionStatusView(status: string)` — ACTIVE good, TRIALING info ("Trialing"), PAST_DUE warn,
  EXPIRED warn, CANCELLED bad, unknown neutral.
- `periodText(a: { isTrial: boolean; endsAt: Date | null; daysRemaining: number | null }, fmt: (d: Date) => string): string`
- `usageSummary(used: number, limit: number): { pct: number; level: "ok" | "near" | "full"; text: string }`
- `GymStatusDot({ status })`, `SubscriptionStatusDot({ status })` replace the two badge components.

- [ ] **Step 1: Write the failing tests** in `tests/unit/web-setup.test.ts`:
  - `humanizeEnum("PAST_DUE")` → `"Past due"`; `humanizeEnum("ACTIVE")` → `"Active"`.
  - `gymStatusView("SUSPENDED")` → `{ label: "Suspended", tone: "warn" }`; `gymStatusView("ON_HOLD")` → `{ label: "On hold", tone: "neutral" }`.
  - `subscriptionStatusView("PAST_DUE")` → `{ label: "Past due", tone: "warn" }`; `("TRIALING")` → `{ label: "Trialing", tone: "info" }`; `("CANCELLED")` → tone `"bad"`.
  - `periodText({ isTrial: true, endsAt: d, daysRemaining: 7 }, () => "3 Jan 2027")` → `"Trial ends 3 Jan 2027, 7 days left"`;
    `{ isTrial: false, daysRemaining: 1 }` → `"Current period ends 3 Jan 2027, 1 day left"`;
    `{ isTrial: true, daysRemaining: 0 }` → `"Trial ended 3 Jan 2027"`; `{ isTrial: false, daysRemaining: -4 }` → `"Period ended 3 Jan 2027"`;
    `{ endsAt: null }` → `"No active period"`.
  - `usageSummary(12, 50)` → `{ pct: 24, level: "ok", text: "12 of 50" }`; `(48, 50)` → `{ pct: 96, level: "near", text: "48 of 50, almost full" }`;
    `(55, 50)` → `{ pct: 100, level: "full", text: "55 of 50, limit reached" }`; `(0, 0)` → `{ pct: 100, level: "full", text: "0 of 0, limit reached" }`;
    `(1500, 2000).text` → `"1,500 of 2,000"`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-setup.test.ts` — Expected: FAIL (modules/exports missing).
- [ ] **Step 3: Implement** the helpers (`usageSummary` uses `usageLevel`; numbers `toLocaleString("en-IN")`).
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Restyle billing**: plan card (plan name `type-fig`, dot Free trial info / Active good /
  Read-only warn, `periodText`, features with `Check` in `text-good-text`), Usage `Panel` with meters
  (`animate-bar-reveal`, `bg-bad`/`bg-warn`/`bg-[var(--chart-1)]`, `role="meter"` kept), history as a
  flush `Panel` table with `SubscriptionStatusDot`, "No change" for no plan and "No end date" for no
  period end. `UpgradeNotice`s stay on top.
- [ ] **Step 6: Restyle audit**: filter form in a toolbar card (labels "What", "Who", "From", "To",
  button "Apply" kept); table in a flush `Panel`; Support → `StatusDot tone="warn"`; IP missing →
  "Not recorded"; the table stays a `table` with cells.
- [ ] **Step 7: Verify** `npx tsc --noEmit` and `npx eslint` on the touched files — Expected: clean.
- [ ] **Step 8: Commit** `feat(web): plan and billing and audit log in the new style`.

### Task 2: Staff and staff member page

**Files:**
- Modify: `src/app/g/[gymSlug]/staff/page.tsx`, `staff/[staffId]/page.tsx`, `staff/invite-dialog.tsx` (copy), `staff/revoke-button.tsx` (if needed)

**Interfaces:**
- Consumes: `initials(name)` from `@/lib/utils`; `Panel`; `StatusDot`.

- [ ] **Step 1: Staff list**: header description `"{used} of {limit} staff accounts on your plan."`
  plus `" 1 invitation waiting."` / `" N invitations waiting."`; `InviteDialog` action unchanged
  (button "Invite staff"). Team grid `ul aria-label="Staff"` of cards (`lift`, `animate-row-in`):
  avatar initials, name link, title, role words, email and phone; a `dl` with Clients (trainers
  only; managers get "Assign clients" link to `#clients`), Classes ahead (number or "None"), Last
  sign-in (date or "Never"). Invitations `Panel` "Invitations waiting" with "{Role}, invited by
  {name}. Expires {date}." and the Revoke button where it was.
- [ ] **Step 2: Staff member page**: header card per the spec (role words, `StatusDot tone="bad"`
  Removed, specialties as chips, controls only under the existing condition); Panels Profile,
  Upcoming classes (one row per class: colour dot, "{day}, {time}", class, room or "Online"),
  Clients (count in the title), Shifts (next 4 weeks), last sign-in line. All guards unchanged.
- [ ] **Step 3: Copy**: invite dialog sentence without a spaced dash.
- [ ] **Step 4: Verify** tsc + eslint — Expected: clean. Screenshot owner and trainer views.
- [ ] **Step 5: Commit** `feat(web): staff pages in the new style`.

### Task 3: Settings page, sections and online payments

**Files:**
- Modify: `src/app/g/[gymSlug]/settings/page.tsx`, `settings-forms.tsx` (currency option, colour swatch radius), `online-payments-tab.tsx`, `online-payments-forms.tsx` (switch)

- [ ] **Step 1: Page**: `LinkTabs` → `Segmented label="Settings sections"` with the same labels and
  `?tab=` hrefs; each section a `Panel` (title and description as today); locations: a count line
  with `LocationDialog` add, then one `Panel` per location with the edit dialog as its action.
- [ ] **Step 2: Online payments**: Panels; Mode `StatusDot` (Test warn, Live good); webhook warning
  `text-warn-text`; currency problem `text-bad-text`; steps list stays numbered (it is a sequence).
  `OnlinePaySwitch` keeps `role="switch"` and its name "Members can pay online", styled as the other
  switches (`sr-only peer` input + track `peer-checked:bg-good`).
- [ ] **Step 3: Currency option** text `"{code}, {label}"`.
- [ ] **Step 4: Verify** tsc + eslint — Expected: clean. Screenshot each section.
- [ ] **Step 5: Commit** `feat(web): settings in the new style`.

### Task 4: Devices section

**Files:**
- Modify: `src/app/g/[gymSlug]/settings/devices-tab.tsx`, `device-forms.tsx` (only colours/copy if needed)

- [ ] **Step 1**: STATUS map → tones (online good, offline bad, never warn, off neutral) shown with
  `StatusDot` beside the device name; `Fact` shows "Not yet" for missing times instead of a dash;
  held-removals box `border-warn/40 bg-warn/5` with the icon `text-warn-text`; clock warning
  `text-warn-text`; "Connect a device" `Panel` with the numbered steps; unlinked and linked tables as
  flush `Panel`s; a blank device name → "No name".
- [ ] **Step 2: Verify** tsc + eslint — Expected: clean. Screenshot with sample devices, removed after.
- [ ] **Step 3: Commit** `feat(web): attendance devices in the new style`.

### Task 5: Notifications, deletion requests, account

**Files:**
- Modify: `src/app/g/[gymSlug]/notifications/page.tsx`, `deletion-requests/page.tsx`, `deletion-requests/request-actions.tsx` (copy), `src/app/account/page.tsx`, `src/app/account/account-forms.tsx` (only if needed)

- [ ] **Step 1: Notifications**: `Segmented label="Notification views"` Unread (count) / All; flush
  `Panel` with `ul aria-label="Notifications"`; unread row: `bg-primary/[0.04]`, icon chip, a dot and
  "New" (normal case, `sr-only` not needed since the word shows). "Mark all as read" and
  "You're all caught up" kept.
- [ ] **Step 2: Deletion requests**: STATUS → tones (REQUESTED "Waiting" warn, COMPLETED "Erased"
  neutral, REJECTED "Rejected" bad); meta as "Requested {when}. Erased {when} by {name}."; reason and
  note as today; copy in `request-actions.tsx` without spaced dashes.
- [ ] **Step 3: Account**: cards → `Panel`s; no " · ".
- [ ] **Step 4: Verify** tsc + eslint — Expected: clean. Screenshots.
- [ ] **Step 5: Commit** `feat(web): notifications, deletion requests and account in the new style`.

### Task 6: Sign-in, choose a gym, signup and invites

**Files:**
- Modify: `src/app/(auth)/login/page.tsx`, `src/app/select-gym/page.tsx`, `src/app/(auth)/signup/page.tsx`, `signup/signup-wizard.tsx`, `signup/complete/[token]/page.tsx`, `signup/confirm/[token]/page.tsx`, `src/app/(auth)/invite/[token]/page.tsx`, `src/app/app/invite/[token]/page.tsx`

- [ ] **Step 1: Login**: brand side `bg-[var(--hero)]` with `GymBuddy night={false}` (decorative),
  the headline and line as today, footer links; form card as today (h1 "Sign in", notice box in
  `bg-primary/10`, link "Request a free trial" without `text-primary`).
- [ ] **Step 2: Choose a gym**: header line "{email}" then a separate "Account & security" link (no
  " · "); platform admin `Panel`; gym cards (`lift`, brand-colour avatar with initials, name, role
  as muted text, chevron); "Request a new gym" kept.
- [ ] **Step 3: Signup, confirm, complete, invite, app invite**: links without `text-primary`, notices
  in tokens, no " · ". Field names and button texts unchanged.
- [ ] **Step 4: Verify** tsc + eslint — Expected: clean. Screenshot login (wide and phone) and Choose a gym.
- [ ] **Step 5: Commit** `feat(web): sign-in and gym picker in the new style`.

### Task 7: Public pages

**Files:**
- Modify: `src/app/join/[gymSlug]/page.tsx`, `join-form.tsx`, `src/app/pay/[purchaseId]/page.tsx`, `checkout.tsx`, `src/app/(legal)/legal-page.tsx` and legal pages with " · ", `src/app/(legal)/meta/whatsapp/connect-client.tsx` (colours only)

- [ ] **Step 1**: tokens instead of raw colours, cards `rounded-[22px]`, no " · " (legal footer line
  becomes separate items), links per Global Constraints. Legal text itself unchanged.
- [ ] **Step 2: Verify** tsc + eslint — Expected: clean; `tests/unit` legal tests (if any) pass. Screenshot join and privacy.
- [ ] **Step 3: Commit** `feat(web): public pages in the new style`.

### Task 8: Platform admin

**Files:**
- Modify: `src/app/admin/layout.tsx`, `admin-nav.tsx`, `page.tsx`, `gyms/page.tsx`, `gyms/gyms-table.tsx`, `gyms/[gymId]/page.tsx`, `plans/page.tsx`, `support/page.tsx`, `trial-requests/page.tsx`, `trial-requests/[requestId]/page.tsx`, `audit/page.tsx`, `tests/e2e/admin.spec.ts`

- [ ] **Step 1**: nav as `Segmented` links (pending trials count kept); overview figures as a
  `FigureStrip` ("Monthly recurring revenue" label kept); gym status line
  "N active, N trial, N suspended, N cancelled" (update the `admin.spec.ts` regex in this commit);
  `GymStatusDot`/`SubscriptionStatusDot`; trial-request and support statuses as dots (support
  "Active until …" warn, "Ended …"/"Expired" neutral); chips for plan, "Existing customer", "Has
  notes" as muted text chips; Panels; dashes → words. Labels, buttons and form fields unchanged
  ("Start support access", "Suspend", "Reason for accessing").
- [ ] **Step 2: Verify** tsc + eslint — Expected: clean. Screenshot overview, gyms, a gym, trial requests.
- [ ] **Step 3: Commit** `feat(web): platform admin in the new style`.

### Task 9: Docs and full verification

**Files:**
- Modify: `docs/WEB_REDESIGN.md` (Part 4 section)

- [ ] **Step 1**: write Part 4 in `docs/WEB_REDESIGN.md` (pages, helpers, copy rules, tests).
- [ ] **Step 2: Run** full `npx vitest run`, `npx tsc --noEmit`, `npx eslint src packages tests prisma`,
  then stop the dev server and `npm run build` — Expected: all pass.
- [ ] **Step 3**: contact sheets into the scratchpad `redesign/final/` (Setup light, sign-in and
  public, admin, dark, phone); confirm no read-only bypass and no sample data remain.
- [ ] **Step 4: Commit** `docs: web redesign part 4`.
