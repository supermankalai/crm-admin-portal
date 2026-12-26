# Web redesign part 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New look on every page (font, type scale, tokens, components), a new shell (top bar, dock, hub tabs, command search) and a new Desk dashboard with a 2D animation and a positive-but-true growth chart.

**Architecture:**
- The look comes from design tokens in `globals.css` plus the shared shadcn components, so all pages change at once.
- The shell is rebuilt around a pure `buildHubs()` mapping.
- The Desk's pure rules live in `packages/shared/src/domain/desk.ts`, its data in `getDashboard()`, and its UI in `src/components/desk/*`.

**Tech Stack:** Next.js 16 (App Router, `next/font`, `template.tsx`), React 19, Tailwind 4, shadcn/ui, Recharts 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-web-redesign-design.md`

## Global Constraints

- Font Archivo via `next/font/google`, subsets `latin` and `latin-ext`, CSS variable `--font-archivo`.
- Type utilities are named `type-title`, `type-section`, `type-label`, `type-fig`, never `text-*` (tailwind-merge).
- Ink `#12161D` is `--primary`. `--brand` = the gym's brandColor, used only for small accents.
- Every animation is off under `prefers-reduced-motion: reduce`.
- Page files export only their default and allowed config (Next.js 16).
- Never run `db:seed`. Integration tests use the test database only.
- Commit on `feat/web-redesign` only; no merge, push or deploy.

## Review Focus

1. **Hubs for every role.** A role with a single page in a hub (e.g. a trainer whose Classes hub holds only My schedule) still gets that hub. A role with zero pages in a hub never sees it.
2. **Growth story with flat or falling data.** No headline claims growth that isn't there. The fallback cumulative visits series never decreases.
3. **New gym with no data.** The Desk renders with zeros, empty lists and the friendly chart line, and no division-by-zero percentages.
4. **Gym time zone.** Hours and "today" use the gym's time zone, not the server's.
5. **Keyboard use.** Command search fully usable with the keyboard: "/" must not trigger while typing in an input, and Esc closes it.

---

### Task 1: Tokens, font, type scale and shared components

**Files:**
- Modify:
  - `src/app/globals.css`
  - `src/app/layout.tsx`
  - `src/components/ui/{button,card,badge,input,textarea,native-select,table,dialog,dropdown-menu,skeleton}.tsx`
  - `src/components/layout/page-header.tsx`
  - `src/components/stat-tile.tsx`
  - `src/components/link-tabs.tsx`
  - `src/components/charts/*.tsx`
  - `src/app/g/[gymSlug]/loading.tsx`
- Sweep: hard-coded heading sizes (`text-2xl font-bold tracking-tight` and similar `h1`/`h2`) in `src/app/**` change to `type-title` / `type-section`.

- [ ] Add the tokens from the spec to `:root` and `.dark`. Add `--brand`, `--canvas`, `--ink`, `--soft`.
- [ ] Add `@utility type-title|type-section|type-label|type-fig`, plus `animate-page-in`, `animate-live`, and a global reduced-motion rule.
- [ ] Load Archivo in `layout.tsx` and map `--font-sans` to it in `@theme inline`.
- [ ] Restyle the components:
  - Card: radius 22, soft shadow
  - Button: radius 12, ink default, `h-10` default
  - Badge: pill; status variants as dot plus text
  - PageHeader title: `type-title`
  - CardTitle: `type-section`
  - StatTile: label plus `type-fig`
  - LinkTabs: pill strip
- [ ] Sweep the headings.
- [ ] Verify with `npm run typecheck`, `npm run lint` and `npx vitest run --project unit`. Expected: all pass.
- [ ] Commit: `feat(web): new type scale, tokens and component look`.

### Task 2: Hubs and the new shell

**Files:**
- Create:
  - `packages/shared/src/domain/hubs.ts`
  - `tests/unit/web-hubs.test.ts`
  - `src/components/layout/dock.tsx`
  - `src/components/layout/hub-tabs.tsx`
  - `src/app/g/[gymSlug]/template.tsx`
- Modify:
  - `src/components/layout/nav-config.ts` (add `hub` to each item)
  - `src/components/layout/gym-shell.tsx` (rewrite)
  - `src/app/g/[gymSlug]/layout.tsx` (pass hub, brandColor, canAddMember)

**Interfaces:**
- Produces:
  - `type HubKey = "desk" | "members" | "money" | "classes" | "grow" | "setup"`
  - `HUBS: { key: HubKey; label: string }[]`
  - `HUB_PATHS: Record<HubKey, string[]>`: extra path segments counted in the hub (money: `invoices`; classes: `live`; members: `deletion-requests`)
  - `buildHubs(items: { label: string; href: string; hub: HubKey | null }[], pathname: string, gymBase: string): { hubs: { key: HubKey; label: string; href: string; items: { label: string; href: string; active: boolean }[]; active: boolean }[]; current: HubKey | null }`

- [ ] **Failing tests** in `tests/unit/web-hubs.test.ts`:
  - hubs keep `HUBS` order
  - a hub with no items is dropped
  - a hub's href is its first item's href
  - `/g/x/invoices/abc` makes money current
  - `/g/x/notifications` gives current null
  - a nested path (`/g/x/members/123`) activates the Members item
  - an item is active on an exact match or a `/`-prefixed sub-path, never on a bare prefix (`/plans` vs `/plansX`)
- [ ] Run `npx vitest run tests/unit/web-hubs.test.ts`. Expected: FAIL (module missing).
- [ ] Implement `hubs.ts`; run the tests again. Expected: PASS.
- [ ] Build the shell:
  - sticky blurred top bar: gym switcher, search pill (opens command search, Task 3), Add member (ink, with `members.create`), bell, account menu (theme toggle inside)
  - hub tab strip under the top bar when the current hub has two or more items
  - main area: `max-w-[1440px]`, `px-4 md:px-10`, `pb-32`
  - fixed glass dock (bottom centre) with `aria-current`
  - the dock and top bar are hidden in print
- [ ] Add `template.tsx` with `animate-page-in`.
- [ ] Verify with typecheck, lint and unit tests. Expected: pass.
- [ ] Commit: `feat(web): dock, hub tabs and new top bar replace the sidebar`.

### Task 3: Command search

**Files:**
- Create:
  - `src/components/layout/command-search.tsx`
  - `src/app/g/[gymSlug]/command-actions.ts` (server action)
  - `packages/shared/src/domain/command-search.ts`
  - `tests/unit/web-command-search.test.ts`

**Interfaces:**
- Produces:
  - `matchCommands<T extends { label: string; keywords?: string[] }>(items: T[], query: string): T[]`: case-insensitive; every query word must prefix-match a word of the label or keywords; empty query returns all
  - `searchMembersAction(gymSlug: string, q: string): Promise<{ id: string; name: string; number: string; status: string }[]>`: `[]` without `members.view` or when the query is under 2 characters; at most 5 results

- [ ] **Failing tests:**
  - "pay" matches "Payments" and "Record a payment"
  - "rec pay" matches only "Record a payment"
  - "" returns everything
  - keywords match ("invoice" finds Payments when keywords contain it)
  - no substring-only matches ("ments" doesn't match "Payments")
- [ ] Implement `matchCommands`; the tests pass.
- [ ] Build the dialog:
  - Radix Dialog with an input (`role="combobox"`, `aria-controls`, `aria-activedescendant`) and grouped listbox options
  - Ctrl/⌘+K anywhere; "/" only when focus isn't in an input, textarea, select or contenteditable
  - ↑/↓/Enter/Esc
  - member results debounced at 200 ms
- [ ] Verify with typecheck, lint and unit tests.
- [ ] Commit: `feat(web): command search for members, pages and actions`.

### Task 4: Desk rules

**Files:**
- Create:
  - `packages/shared/src/domain/desk.ts`
  - `tests/unit/web-desk.test.ts`

**Interfaces:**
- Produces:
  - `greetingFor(hour: number): string`
  - `hourlyProfile(rows: { day: DateString; hour: number; n: number }[], today: DateString, nowHour: number): { hours: { hour: number; today: number; usual: number }[]; todaySoFar: number; usualSoFar: number }`
    - usual = the per-hour average over the past same weekdays that had any check-ins
    - hours run from min(5, first hour with data) to max(22, last hour with data)
  - `type Story = { key: "members" | "revenue" | "visits"; up: boolean; cumulative: boolean; points: { month: DateString; value: number }[]; change: number | null }`
    - `change` is an absolute delta for members, a whole-number percent for revenue and visits, and null for cumulative stories
  - `buildStories(input: { months: DateString[]; activeMembers: number[]; revenue: number[] | null; visits: number[] }): { stories: Story[]; defaultKey: Story["key"] }`

- [ ] **Failing tests:**
  - greetings at hours 5, 11, 12, 16, 17, 21, 22 and 3
  - `hourlyProfile`:
    - averages over 2 past days with data when 4 exist and 2 are empty
    - range widens to hour 23 when data exists there
    - `usualSoFar` only counts hours ≤ nowHour
  - `buildStories`:
    - members rising → default members, change +N
    - members flat with revenue rising in the last full month → default revenue, change 12 (percent of the previous month, rounded)
    - nothing rising → default visits with `cumulative: true` and non-decreasing points
    - previous month 0 → change null, up false (no divide by zero)
    - revenue null (no permission) → no revenue story
- [ ] Implement; the tests pass.
- [ ] Commit: `feat(web): desk rules for greetings, hourly profile and growth stories`.

### Task 5: Desk data

**Files:**
- Modify:
  - `src/server/services/dashboard.ts` (add fields)
  - `tests/integration/members.test.ts` (extend the dashboard test) or create `tests/integration/desk.test.ts`

**Interfaces:**
- Produces new `getDashboard()` fields:
  - `hourlyRows`: rows for `hourlyProfile`
  - `nowHour`
  - `visitsByMonth: number[]`
  - `atTheDoor: { memberId; name; at: Date; plan: string | null; daysLeft: number | null; flag: "trial" | "overdue" | "ending" | null }[]`
  - `classesToday: { id; name; color; startsAt; endsAt; trainer; booked; capacity; status }[]`
  - `toCall: { memberId; name; reason: "expired" | "overdue" | "ending"; detail: string }[]`
  - `monthSoFar: { net: number; lastMonthSameSpan: number } | null`

- [ ] **Failing integration test** `tests/integration/desk.test.ts`:
  - three check-ins today (one by a trial visitor, one by a member with an overdue invoice) → `atTheDoor` newest first with the flags trial, overdue, null
  - a membership that expired 2 days ago and was never renewed → in `toCall` as expired
  - `visitsByMonth` length 6 with today's count in the last slot
  - the front desk role gets `monthSoFar` null
- [ ] Run `npx vitest run --project integration tests/integration/desk.test.ts`. Expected: FAIL.
- [ ] Implement the queries (sequential inside the existing `inTenant`; visibility via `visibilityWhere(ctx)`); the test passes.
- [ ] Run `tests/integration/members.test.ts` too. Expected: PASS.
- [ ] Commit: `feat(web): desk data for door feed, classes today, calls and hourly check-ins`.

### Task 6: Desk UI

**Files:**
- Create in `src/components/desk/`:
  - `hero.tsx`
  - `gym-buddy.tsx` (SVG and CSS keyframes)
  - `count-up.tsx`
  - `hour-bars.tsx`
  - `growth-card.tsx`
  - `door-card.tsx`
  - `classes-card.tsx`
  - `call-card.tsx`
  - `auto-refresh.tsx`
- Modify: `src/app/g/[gymSlug]/dashboard/page.tsx` (rewrite)

- [ ] Build the cards from the spec, laid out:
  - first the hero
  - then a row: growth card (2/3) beside this month so far plus to call (1/3)
  - then a row: at the door, classes today
- [ ] Trainer and front-desk variants follow the permissions.
- [ ] `AutoRefresh` calls `router.refresh()` every 90 s while `document.visibilityState === "visible"`.
- [ ] Verify with typecheck, lint, unit tests and `npm run build`.
- [ ] Run Playwright screenshots of the Desk and three other pages on the dev server; fix layout problems found.
- [ ] Commit: `feat(web): new Desk with live hero, 2D gym buddy and growth chart`.

### Task 7: Final review

- [ ] Run the whole unit and integration suites.
- [ ] Dispatch a fresh whole-branch review; fix Critical and Important findings with tests.
- [ ] Write the short docs note in `docs/WEB_REDESIGN.md`.
