# Web redesign part 2 (Members + Money) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members split view, new member profile, restyled Money pages and the shared motion layer.

**Architecture:** Pure wording/calendar/money helpers in `packages/shared/src/domain` (unit tested);
new member queries in `src/server/services/members` (integration tested); a `members/layout.tsx`
with a client `MembersBrowser` keeps the list alive while the right panel changes; Money pages keep
their services and change only their markup. Motion is CSS utilities plus one sliding-pill hook.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Radix, Recharts 3, Prisma 7, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-web-redesign-part2-design.md`

## Global Constraints

- Run vitest from `C:\superkalai\crm-admin-portal` (uppercase C) in PowerShell.
- Page files export only `default`, `metadata` and route config.
- Never run `db:seed`; never modify dev DB rows.
- Permission rules unchanged: `members.view` for members, `payments.view` for payments/invoices,
  `payments.record` + writable + no support session for selling.
- Status = dot + words; status text uses `text-good-text` / `text-warn-text` / `text-bad-text`.
- Big figures: `type-fig`, proportional digits; tables: `tabular-nums`.
- Animations ≤ 480 ms; stagger only the first 12 items; everything off under reduced motion.

## Review Focus

1. A trainer (no `members.viewAll`) sees only their clients in list, counts, overview and calendar.
2. Filter chips' counts equal the rows each chip shows (same `statusWhere`), including "ending".
3. A member renewed in advance is not "ending" and shows "Renewed".
4. Reloading `/members?status=ending&q=ra` restores the same list; switching members keeps it.
5. Staff without `payments.view` never get payment rows or amounts in the profile.

---

### Task 1: Motion layer and shared pieces

**Files:**
- Modify: `src/app/globals.css` (`lift`, `shimmer`, `animate-panel-in`, menu/dialog motion)
- Create: `src/components/motion/use-sliding-pill.ts`, `src/components/ui/segmented.tsx`, `src/components/figure-strip.tsx`
- Modify: `src/components/layout/gym-shell.tsx` (Dock + HubTabs use the hook), `src/components/ui/skeleton.tsx`, `src/components/ui/dialog.tsx`, `src/components/ui/dropdown-menu.tsx`, `src/components/layout/command-search.tsx` (headings `role="presentation"`)

**Interfaces:**
- `useSlidingPill(activeKey: string | null, deps?: unknown[]): { register(key): (el) => void; pill: { x: number; w: number } | null }` — re-measures on `ResizeObserver` and `document.fonts.ready`.
- `Segmented({ label, items: { key, label, href?, count? }[], active, onSelect? })` — links when `href`, buttons otherwise; `aria-current`/`aria-pressed`.
- `FigureStrip({ items: { label, value: ReactNode, hint?: ReactNode }[] })`.

- [ ] Step 1: Build the pieces; visual-only (no component test library) — verify by tsc, eslint and screenshots.
- [ ] Step 2: `npx tsc --noEmit -p .` and eslint on touched files. Expected: clean.
- [ ] Step 3: Commit `feat(web): shared motion — sliding pills, lift, shimmer, smoother dialogs and menus`.

### Task 2: Pure helpers

**Files:**
- Modify: `packages/shared/src/domain/money.ts`, `tests/unit/money.test.ts`
- Create: `packages/shared/src/domain/member-list.ts`, `tests/unit/web-members.test.ts`

**Interfaces:**
- `formatMoneyFigure(amountMinor, currency, locale = "en-IN"): string` — whole units when `amountMinor % 100 === 0`, else 2 decimals.
- `type RowTone = "good" | "warn" | "bad" | "info" | "neutral"`
- `memberRowStatus(row: { prospect: boolean; status: MemberStatus; endDate: string | null; startDate?: string | null; cancelling: boolean; renewed: boolean }, today: string): { tone: RowTone; text: string }`
- `visitCalendar(days: string[], today: string, weeks = 26): { date: string; visited: boolean; today: boolean; future: boolean }[][]` — columns of 7 (Mon–Sun), last column holds today.
- `usualVisitTime(hours: number[]): string | null` — "6–7 AM" for the most common hour when ≥ 3 visits; null otherwise.

Tests (`tests/unit/web-members.test.ts`), each seen failing first:
- `formatMoneyFigure(219362_00,"INR")` → "₹2,19,362"; `445110` → "₹4,451.10".
- trial → `{neutral,"Trial visitor"}`; none → "No membership"; expired → `{bad,"Expired"}`; frozen → `{info,"Frozen"}`;
  active ending today → `{warn,"Last day"}`; 3 days → `{warn,"3 days left"}`; 3 days + renewed → `{good,"Renewed"}`;
  40 days → `{good,"40 days left"}`; cancelling 10 days → `{warn,"Cancelling, 10 days left"}`.
- `visitCalendar`: 26 columns × 7; today in the last column at its weekday; days after today `future`; visited flags.
- `usualVisitTime([6,6,6,7,18])` → "6–7 AM"; `[18,18,18]` → "6–7 PM"; `[6,7]` → null; `[11,11,11]` → "11 AM–12 PM".

- [ ] Steps: write tests → run (fail) → implement → run (pass) → commit `feat(web): member row wording, visit calendar and money figures`.

### Task 3: Member queries

**Files:**
- Modify: `packages/shared/src/validation/members.ts` (`ending`), `src/server/services/members/shared.ts`, `src/server/services/members/list.ts`
- Create: `src/server/services/members/overview.ts`, `tests/integration/members-browser.test.ts`

**Interfaces:**
- list rows gain `prospect: boolean`, `renewed: boolean`, `startDate: string | null`.
- `memberFilterCounts(ctx): Promise<Record<"all" | "active" | "ending" | "expired" | "frozen" | "none" | "trial", number>>`
- `membersOverview(ctx): Promise<{ ending: { id, name, photoFileId, planName, endDate, daysLeft }[]; joined: { id, name, photoFileId, joinedAt }[] }>`
- `memberVisitDays(ctx, memberId): Promise<{ days: string[]; hours: number[] }>` (local dates/hours, last 182 days, allowed only, visibility checked).

Tests: ending filter includes a member ending in 3 days, excludes one renewed in advance and one ending in 20 days; counts match `listMembers` totals per chip; `renewed` true for the renewed member; trainer counts/overview only own clients; `memberVisitDays` returns local dates and refuses a member the trainer can't see.

- [ ] Steps: tests → fail → implement → pass → commit `feat(web): members ending filter, chip counts, overview and visit days`.

### Task 4: Members split view

**Files:**
- Create: `src/app/g/[gymSlug]/members/layout.tsx`, `members-browser.tsx`, `template.tsx`, `loading.tsx`
- Modify: `src/app/g/[gymSlug]/members/page.tsx` (overview panel), `members/actions.ts` (`listMembersAction`), `src/components/desk/hero.tsx` or dashboard page (ending link)
- Delete: `members/members-table.tsx` if unused

- [ ] Steps: build; screenshots at 1440 and 390 wide; tsc/eslint; commit `feat(web): members split view`.

### Task 5: Member profile

**Files:** `src/app/g/[gymSlug]/members/[memberId]/page.tsx`; create `src/components/members/membership-ring.tsx`, `visit-calendar.tsx`.

- [ ] Steps: build; screenshots; commit `feat(web): new member profile with membership ring and visit calendar`.

### Task 6: Add, edit, import

**Files:** `members/new/page.tsx`, `members/[memberId]/edit/page.tsx`, `members/import/*`, `src/components/members/member-form.tsx`.

- [ ] Steps: restyle; screenshots; commit `feat(web): add, edit and import in the new style`.

### Task 7: Payments, invoices, online purchases

**Files:** `src/app/g/[gymSlug]/payments/page.tsx`, create `src/components/money/method-bar.tsx`, `payments/loading.tsx`; `packages/shared/src/domain/date-range.ts` + unit tests for `rangePreset(key, today)`.

- `rangePreset("month" | "30d" | "90d", today): { from, to }`; `presetFor(from, to, today): key | "custom"`.

- [ ] Steps: tests → fail → implement → pass; restyle; validate the method palette with the dataviz validator; commit `feat(web): payments in the new style`.

### Task 8: Sell and invoice detail

**Files:** `payments/sell/sell-form.tsx`, `payments/sell/page.tsx`, `invoices/[invoiceId]/page.tsx`, `invoice-actions.tsx` (markup only).

- [ ] Steps: restyle; screenshots; commit `feat(web): plan cards when selling, receipt-style invoice`.

### Task 9: Plans and reports

**Files:** `plans/page.tsx`, `plans/plan-dialog.tsx` (trigger only), `reports/page.tsx`, `src/components/charts/*`.

- [ ] Steps: restyle; screenshots; commit `feat(web): plan cards and restyled reports`.

### Task 10: Docs and verification

- [ ] Update `docs/WEB_REDESIGN.md` (part 2 section).
- [ ] Full vitest, tsc, eslint, `npm run build`.
- [ ] Screenshots light/dark/mobile of every page touched.
- [ ] Commit `docs: web redesign part 2`.
