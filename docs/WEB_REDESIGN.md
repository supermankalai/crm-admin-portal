# Web redesign (part 1): shell, type and the Desk

The web app for gym staff no longer has a sidebar. It has a top bar, a dock of six hubs at the
bottom of the screen, one typeface and type scale everywhere, and a new home page, the **Desk**.

Design: [superpowers/specs/2026-12-27-web-redesign-design.md](superpowers/specs/2026-12-27-web-redesign-design.md).
Plan: [superpowers/plans/2026-12-27-web-redesign-part1.md](superpowers/plans/2026-12-27-web-redesign-part1.md).
Parts 2 (Members) and 3 (the other hubs) restyle the pages inside the shell.

## Type and colour

- One family, **Archivo** (`next/font/google`, self-hosted, so the CSP needs nothing new).
- Four type utilities in `src/app/globals.css`; use these, not ad hoc sizes:

  | Utility | Use |
  |---|---|
  | `type-title` | page titles (`PageHeader`, detail pages, auth pages) |
  | `type-section` | card and section headings (`CardTitle`, dialog titles) |
  | `type-label` | small labels above a figure |
  | `type-fig` | big standalone figures (light weight, proportional digits; add `tabular-nums` only for numbers in a column) |

- Tokens: `--brand` is the gym's own colour (set on the shell wrapper from `gym.brandColor`);
  `--hero*` is the dark Desk card; `--good`, `--warn`, `--bad` are status colours for marks
  (dots, bars, icons) and always sit next to words or an icon, never alone. Status *text* uses the
  darker `text-good-text`, `text-warn-text`, `text-bad-text` shades, which reach 4.5:1 on the cards
  in both themes. Light is the default theme; dark only when picked.

## Shell

- **Top bar** (`src/components/layout/gym-shell.tsx`): gym switcher, search pill, *Add member*,
  bell, account menu (theme toggle lives here).
- **Dock**: one button per hub the person can use; the hub list comes from `GYM_NAV`
  (`src/components/layout/nav-config.ts`) through `buildHubs` (`packages/shared/src/domain/hubs.ts`).
  A hub with no pages for that role is not shown; a hub with one page still is.
- **Hub tabs**: pills under the top bar when the current hub has more than one page. In-page tabs
  (`LinkTabs`) stay underlined so the two levels look different.
- **Command search**: `Ctrl K` / `⌘ K`, or `/` when not typing in a field. Finds members (live,
  `searchMembersAction`, needs `members.view`), quick actions and pages. Arrow keys, Enter, Esc.
- Quick actions and *Add member* are hidden during support sessions and while the gym is
  read-only (`ctx.access.writable` false).

**Adding a page:** add it to `GYM_NAV` with its `hub` and a few `keywords` (search matches word
prefixes of the label and keywords). Pages reached only from inside another page (for example
`invoices` under Money) go in `HUB_PATHS` so the right hub lights up.

## The Desk (`/dashboard`)

Server data: `getDashboard` (`src/server/services/dashboard.ts`). Wording and rules:
`packages/shared/src/domain/desk.ts` (all pure and unit tested). Components: `src/components/desk/`.

| Part | What it shows |
|---|---|
| Hero | Greeting by gym-local hour, check-ins today against a usual same weekday by this hour (average of the last 4 such days that had any check-ins; the current hour counts only the minutes gone, so the comparison is fair at 6:05 as well as 6:55), collected today (or *My clients* / *Active members* without `dashboard.financials`), memberships ending this week, hourly bars, and the gym buddy (sun 5 AM–5 PM, moon otherwise; large screens only). |
| At the door | Today's latest 6 arrivals, one row per member, with one flag: trial visit, unpaid invoice past due (*Collect*), or ending within 3 days (*Renew*). A member whose next membership is already queued shows *renewed* and gets no flag. Trainers see only their own clients. |
| Classes today | All of today's sessions (up to 60) with a *Now* line; past ones dimmed. Trainers who only run their own classes see those. |
| To call today | Lapsed in the last 7 days and not renewed, then unpaid past due, then ending within 3 days and not yet renewed; one row per member. |
| Month so far | Payments less refunds since the 1st, against last month by the same date (financial roles only). |
| Your gym's progress | Members, Revenue (financial roles) or Workouts over 6 months. |

**How the progress chart stays honest.** It opens on the first story that truly went up, in the
order members, revenue, workouts:
members are up only if they rose over the period *and* are not falling now; revenue and workouts
compare the last full month with the one before (no percentage when the month before was zero).
If nothing went up, it shows the running total of workouts, which only ever rises. The current
month is drawn dashed ("December so far") so a partial month never looks like a drop. The y-axis
fits the data with round steps (`niceScale`) and is labelled. When the axis does not start at
zero the chart is a line only, with no shaded area, because a filled area implies a zero baseline.

**Who sees money on the Desk.** Two permissions, checked separately:

- `dashboard.financials`: collected today, *Month so far*, and the Revenue story in the chart.
- `payments.view`: unpaid invoices, so the *Collect* flag and amount at the door and the unpaid
  rows in *To call today*. Without it (most trainers) those rows are simply not there; no amounts
  are loaded on the server either.

The Desk refreshes itself every 90 seconds while the tab is visible. Figures roll to new values on
a refresh, never on first load.

## Motion

Page enter (`template.tsx`), cards rising in one after another, hourly bars growing, the live dot,
the gym buddy (`.gb-*` keyframes) and the chart drawing in. A person who has asked their system
for reduced motion gets none of it: a global rule in `globals.css` stops CSS animation, and the
chart and count-up check `prefers-reduced-motion` themselves.

## Tests

- Unit: `tests/unit/web-hubs.test.ts`, `web-command-search.test.ts`, `web-desk.test.ts`.
- Integration: `tests/integration/desk.test.ts` (door order and flags, calls, hourly and monthly
  counts, financial visibility, trainer scoping, other gyms never shown).
