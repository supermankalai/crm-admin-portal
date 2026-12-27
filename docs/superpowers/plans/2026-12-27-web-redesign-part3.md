# Web redesign part 3 (Classes + Grow) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grouped Grow navigation and the canvas Leads page; Classes, personal training, workouts and
every Grow page in the new style.

**Architecture:** Nav grouping and active-tab rules are pure (`packages/shared/src/domain/hubs.ts`,
unit tested); a few pure helpers for share folding and class fill (unit tested); pages keep their
services and permission guards and change only markup, using shared `Panel`, `ShareBar`, `WeekNav`,
`FigureStrip`, `Segmented` and `StatusDot`.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Radix, Recharts 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-web-redesign-part3-design.md`

## Global Constraints

- Run vitest from `C:\superkalai\crm-admin-portal` (uppercase C) in PowerShell.
- Page files export only `default`, `metadata` and route config.
- Never run `db:seed`; never modify dev DB rows.
- Write guards unchanged: every `ctx.access.writable && !ctx.supportSessionId` (and permission) check
  stays; no write control renders on a read-only gym or in a support session.
- Status = dot + words; no `Badge` for status on restyled pages; no "—" for missing values.
- Big figures: `type-fig`; money headlines `formatMoneyFigure`, tables `formatMoney`.
- Panels `rounded-[22px] border bg-card shadow-card`; grids holding tables use `grid-cols-1`/`min-w-0`;
  `Segmented` in a row gets `className="min-w-0 shrink"`.
- Animations ≤ 480 ms; reduced motion respected.

## Review Focus

1. Every Grow page is reachable from the grouped tabs for the roles that could reach it before
   (managers see Lead forms; staff with only `leads.view` don't), and the right tab is active on
   nested pages (`/marketing/leads/<id>` → Leads, `/marketing/forms` → Lead forms).
2. Old links to `/marketing/leads?...` land on the same leads with the same filters.
3. Read-only gyms and support sessions never see add, edit, move, book, cancel or delete controls on
   any restyled page.
4. Revenue figures on the Leads page and package prices stay hidden from roles that couldn't see them.
5. The timetable and My schedule show the right week and day in the gym's timezone, and the week
   links keep the trainer/room filters.

---

### Task 1: Shared pieces and grouped hub tabs

**Files:**
- Modify: `packages/shared/src/domain/hubs.ts`, `tests/unit/web-hubs.test.ts`
- Modify: `src/components/layout/nav-config.ts`, `src/app/g/[gymSlug]/layout.tsx`, `src/components/layout/gym-shell.tsx` (HubTabs groups)
- Create: `src/components/panel.tsx`, `src/components/charts/share-bar.tsx`, `src/components/week-nav.tsx`, `packages/shared/src/domain/shares.ts`, `tests/unit/web-shares.test.ts`
- Modify: `src/components/money/method-bar.tsx` (wraps ShareBar), payments and reports pages (use `Panel`)

**Interfaces:**
- `HubItem = { label; href; hub; group?: string }`; hub items carry `group`.
- `buildHubs` active item = the longest `href` that contains the path.
- `foldShares(items: { key; label; value }[], max = 5): { key; label; value }[]` — sorted by value desc;
  beyond `max - 1` parts the rest become `{ key: "other", label: "Other" }`; zero values dropped.
- `Panel({ title?, description?, action?, flush?, className?, children })`.
- `ShareBar({ items: { key, label, value, display }[], label })`.
- `WeekNav({ label, prevHref, nextHref, thisWeekHref?, isThisWeek })`.

- [ ] Step 1: Tests — `web-hubs`: "lights the longest matching tab" (`/marketing/forms` → Lead forms;
      `/marketing/leads/x` → Leads), "passes groups through in order"; `web-shares`: folds a sixth
      part into Other, keeps order by size, drops zeros, no Other when ≤ max. Run: RED.
- [ ] Step 2: Implement; run: GREEN. Build components; tsc + eslint clean.
- [ ] Step 3: Commit `feat(web): grouped hub tabs and shared panels, share bar, week nav`.

### Task 2: Classes timetable, scheduling and setup

**Files:** `classes/page.tsx`, `classes/new/page.tsx`, `classes/new/session-form.tsx` (markup only), `classes/setup/page.tsx`, `classes/setup/setup-dialogs.tsx` (triggers only), `packages/shared/src/domain/classes-view.ts`, `tests/unit/web-classes.test.ts`

**Interfaces:** `classFill(booked: number, capacity: number | null, cancelled: boolean): { tone: RowTone; text: string; fraction: number | null }`.

- [ ] Step 1: Test `classFill` (open, almost full, full, no capacity, cancelled). RED, then GREEN.
- [ ] Step 2: Restyle per spec goal 5; WeekNav; filters keep trainer/room in week links.
- [ ] Step 3: tsc/eslint; screenshots; commit `feat(web): classes timetable in the new style`.

### Task 3: Class page, live page header, My schedule

**Files:** `classes/[sessionId]/page.tsx`, `classes/[sessionId]/session-actions.tsx` (markup only), `live/[kind]/[sessionId]/page.tsx` (header), `schedule/page.tsx`

- [ ] Step 1: Restyle per spec goals 6–7; booking statuses as dots; keep "Booked (n)", "Nobody waiting.", "N on waitlist", "x/y booked" texts.
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): class page and my schedule in the new style`.

### Task 4: Personal training

**Files:** `pt/page.tsx`, `pt/clients/page.tsx`, `pt/sessions/page.tsx`, `pt/packages/page.tsx`, `pt/clients/[memberId]/page.tsx`, `pt/pt-shared.tsx`

- [ ] Step 1: Overview figure strip + panels; tables in flush panels with status dots; sessions use WeekNav; client page panels.
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): personal training in the new style`.

### Task 5: Workout plans

**Files:** `workouts/page.tsx`, `workouts/[planId]/page.tsx`, `workouts/new/page.tsx`, `workouts/[planId]/edit/page.tsx`

- [ ] Step 1: Status chips (Segmented) instead of LinkTabs; plans panel; day cards.
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): workout plans in the new style`.

### Task 6: Leads page (canvas)

**Files:** `marketing/page.tsx` (overview + leads merged), `marketing/leads/page.tsx` (redirect), `marketing/board.tsx`, `marketing/marketing-shared.tsx` (StageDot, SourceDot; MarketingTabs removed once unused), `marketing/lead-forms.tsx` (post-delete route), `src/app/g/[gymSlug]/layout.tsx` (command action href)

- [ ] Step 1: Strip + ShareBar sources + board/list + panels (spec goal 2); `/marketing/leads` redirects keeping the query.
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): leads page with the lead board`.

### Task 7: Lead page, lead forms, Meta ads, WhatsApp

**Files:** `marketing/leads/[leadId]/page.tsx`, `marketing/forms/page.tsx`, `marketing/meta/page.tsx` (+ ad performance), `marketing/meta/confirm/page.tsx`, `marketing/whatsapp/page.tsx`

- [ ] Step 1: Panels and dots; Meta ads gets the performance section with period chips.
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): lead, forms, meta and whatsapp pages in the new style`.

### Task 8: Announcements, home banners, shop, studio

**Files:** `announcements/page.tsx`, `banners/page.tsx`, `banners/banner-row.tsx`, `shop/orders/page.tsx`, `shop/products/page.tsx`, `shop/shop-tabs.tsx`, `studio/page.tsx`

- [ ] Step 1: Panels, dots, order status chips with counts (Segmented).
- [ ] Step 2: tsc/eslint; screenshots; commit `feat(web): announcements, banners, shop and studio in the new style`.

### Task 9: Docs and verification

- [ ] Update `docs/WEB_REDESIGN.md` (part 3 section).
- [ ] Full vitest, tsc, eslint, `npm run build`.
- [ ] Screenshots light/dark/phone of every touched page.
- [ ] Commit `docs: web redesign part 3`.
