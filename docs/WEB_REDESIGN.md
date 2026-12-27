# Web redesign: shell, type, the Desk, Members, Money, Classes and Grow

The web app for gym staff no longer has a sidebar. It has a top bar, a dock of six hubs at the
bottom of the screen, one typeface and type scale everywhere, and a new home page, the **Desk**.

Design: [superpowers/specs/2026-12-27-web-redesign-design.md](superpowers/specs/2026-12-27-web-redesign-design.md).
Plan: [superpowers/plans/2026-12-27-web-redesign-part1.md](superpowers/plans/2026-12-27-web-redesign-part1.md).
Part 2 (Members and Money) and part 3 (Classes and Grow) are described below. Part 4 restyles
the remaining pages.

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

Pages are at most 1680 px wide (`max-w-[1680px]` on the top bar and `main`), so big monitors get
more room while lines and charts stay readable.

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

Layout on wide screens (`xl`): *At the door* and *Classes today* share a row and match heights (an
empty one centres its message), *Your gym's progress* sits under them, and *To call today*, *Month so
far* and *New members* stack in a right-hand column beside both, so a long call list never leaves
holes on the left. On tablets the call list sits beside the two figures; on phones everything stacks.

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

## Part 2: Members and Money

Design: [superpowers/specs/2026-12-27-web-redesign-part2-design.md](superpowers/specs/2026-12-27-web-redesign-part2-design.md).
Plan: [superpowers/plans/2026-12-27-web-redesign-part2.md](superpowers/plans/2026-12-27-web-redesign-part2.md).

### Shared pieces

| Piece | Where | Use |
|---|---|---|
| `Segmented` | `src/components/ui/segmented.tsx` | Filter and period chips with a sliding pill and optional counts. Items are links (`href`), so filters live in the address and survive a reload. In a horizontal row pass `className="min-w-0 shrink"` so the chips wrap on phones. |
| `useSlidingPill` | `src/components/motion/use-sliding-pill.ts` | One hook for the dock, hub tabs and chips; re-measures on resize and once the font loads. |
| `FigureStrip` | `src/components/figure-strip.tsx` | A row of headline figures in one card; `lead` makes the first one larger. Replaces `StatTile` rows on restyled pages. |
| `StatusDot` | `src/components/status-dot.tsx` | A coloured dot plus words (`good`, `warn`, `bad`, `info`, `neutral`). Status is never colour alone. |
| `MethodBar` | replaced in part 3 by `ShareBar` | Payment-method shares as one segmented bar with a legend (name, amount, percent). Colours follow `--chart-1..5` in a fixed order. |
| `MembershipRing`, `VisitCalendar` | `src/components/members/` | Days left of the current membership; 26 weeks of visits. |
| Money figures | `formatMoneyFigure` (`@/domain/money`) | Headline amounts drop `.00`. Tables keep `formatMoney` (two decimals) so columns line up. |
| Period presets | `@/domain/date-range` | `rangePreset`, `presetFor`: this month, last 30 days, last 90 days, or custom. |

Panels on restyled pages are `rounded-[22px] border bg-card shadow-card`; titles use `type-section`.
Grids that hold tables or tab rows need `grid-cols-1` (or `min-w-0` on the item), or a wide row
pushes the page sideways on phones.

### Members

- **Split view.** `members/layout.tsx` renders the list (`members-browser.tsx`, a client component
  fed by `listMembersAction`) on the left and the page on the right: the open member, the add/edit
  form, import, or an overview (renew this week, joined recently). Changing member keeps the list's
  scroll and filters; `template.tsx` slides the panel in. On phones the list and the member are
  separate screens.
- **Filters**: All, Active, Ending, Expired, Frozen, No membership, Trial, each with a count
  (`memberFilterCounts`). **Ending** means active today, last day within 7 days counting today
  (`ENDING_WITHIN_DAYS`), nothing queued after it, and not a trial plan. The Desk's "ending this
  week" uses the same rule and links to this filter.
- **Row wording** comes from `memberRowStatus` (`packages/shared/src/domain/member-list.ts`): a member
  who already renewed says so and is never shown as ending.
- **Profile** (`members/[memberId]/page.tsx`): one card with the status line, then tabs. Overview
  shows the membership ring, attendance (visits this month, usual time, the calendar), payments and
  the last WhatsApp messages; Details holds contact, emergency contact, device access, the member
  app and WhatsApp settings. *Collect* appears only with `payments.view` and an amount due;
  *Renew* only when the gym is writable and the person has `payments.record`.
- **Add, edit, import**: the member form is one card with named sections (`MemberForm` takes a
  `heading`). Import is three numbered steps with a drop zone.
- Trainers see only their own clients everywhere here: list, counts, overview and visit days all go
  through `visibilityWhere`.

### Money

- **Payments** (`payments/page.tsx`): period chips (default last 30 days) and a summary card with
  net received as the big figure, received, refunded, the payment count and the by-method bar;
  method chips above the table. With a method chosen, refunds count only that method's payments
  (`listPayments`), so "Net received by card" is right. Invoices and online purchases use status
  chips.
- **Selling a membership** (`payments/sell/sell-form.tsx`): plans are cards to pick; the receipt
  summary on the right stays in view and says what is paid now.
- **Invoice** (`invoices/[invoiceId]/page.tsx`): a receipt. The amount due (or paid) is the big
  figure, then the lines, a tear line, then payments and refunds.
- **Plans** (`plans/page.tsx`): a card per plan with the price up front and members, freezing and
  cancelling rules underneath.
- **Reports** (`reports/page.tsx`): period chips (last 30 days, last 90 days, this month, last 12
  months, custom), a figure strip per report, then charts and tables in panels. Bars are at most
  24px wide (20px when horizontal) with rounded ends; the line chart is a 2px line with dots and
  no fill.

### Motion added in part 2

`animate-panel-in` (member panel), `lift` (hover on cards), `animate-shimmer` (skeletons in
`loading.tsx`), `animate-ring-draw` (membership ring, `--ring-from`), `animate-bar-reveal` (the
method bar wipes in), and gentler dialog and menu open/close. The reduced-motion rule covers all of
them. `color-scheme` follows the theme so native date pickers and selects match dark mode.

### Tests added in part 2

- Unit: `tests/unit/web-members.test.ts` (row wording, calendar, usual time, money figures),
  `web-date-range.test.ts`.
- Integration: `tests/integration/members-browser.test.ts` (ending rule, chip counts equal rows,
  overview, visit days, trainer visibility); `billing.test.ts` (refunds under a method filter).

## Part 3: Classes and Grow

Design: [superpowers/specs/2026-12-27-web-redesign-part3-design.md](superpowers/specs/2026-12-27-web-redesign-part3-design.md).
Plan: [superpowers/plans/2026-12-27-web-redesign-part3.md](superpowers/plans/2026-12-27-web-redesign-part3.md).

### Shared pieces

| Piece | Where | Use |
|---|---|---|
| `Panel` | `src/components/panel.tsx` | The standard card: optional title, one short line and an action on the right. `body="padded"` for text and lists (lists inside use `-my-3 divide-y` with `py-3` rows), `"chart"` for charts, `"flush"` for tables, whose first and last columns line up with the title. |
| `ShareBar` | `src/components/charts/share-bar.tsx` | Shares of a whole as one segmented bar with a legend. Replaces part 2's `MethodBar`. Colours go by rank in a fixed order, so pass items largest first; `foldShares` (`@/domain/shares`) folds anything past five into "Other". |
| `WeekNav` | `src/components/week-nav.tsx` | Previous, this week (or *Today*), next. Links keep the page's other filters. |
| `StageDot`, `SourceDot` | `marketing/marketing-shared.tsx` | A lead's stage as a dot and word; the source as quiet text (sources are not colour-coded, because colour would follow rank). |
| Grouped hub tabs | `group` on `GYM_NAV` items, `buildHubs` | Grow's tabs come in three labelled runs: Find members (Leads, Lead forms, Meta ads), Talk to members (WhatsApp, Announcements, Home banners), Sell more (Shop, Studio). The longest matching tab is the active one, so `/marketing/meta` lights *Meta ads*, not *Leads*. |

Pure helpers, unit tested: `classFill` (`@/domain/classes-view`: tone, words and fraction for a
class's spots), `leadAge` and `leadGoalLine` (`@/domain/leads-view`: "12 min", "Yesterday", "16 Dec";
"Weight loss, mornings").

### Classes

- **Timetable** (`classes/page.tsx`): a week at a time in the gym's time zone, a column per day with
  class cards (colour edge, fill meter, a dot for full or waitlist). Figures are 2×2 on phones.
- **Class page** (`classes/[sessionId]/page.tsx`): the class's colour, place and trainer, then
  Booked, Waitlist and Cancelled panels; each booking's state is a dot.
- **My schedule** (`schedule/page.tsx`): a panel per day with shifts, classes and PT sessions in one
  list sorted by start time.
- **Personal training** (`pt/`): figures, trainer table, goals as a `ShareBar`, sessions by week with
  *Today*; a client's page has a panel per package, plan and progress measure. PT keeps its own
  in-page tabs.
- **Workout plans** (`workouts/`): status chips, then a panel per day with numbered exercises
  ("3 × 12, rest 90 s").

### Grow

- **Leads** (`marketing/page.tsx`, title *Leads*) is the old overview and the old leads list in one
  page: period chips, figures with where leads come from, then the lead board (cards show the goal,
  the age of the lead and the follow-up) or the list, *By source*, *Follow-ups due* and
  *Tracked automatically*. `/marketing/leads` redirects here and keeps its filters
  (`?view=list&source=...`).
- **Lead page** (`marketing/leads/[leadId]/page.tsx`): a stage track (`aria-label="Stage"`, the
  current stage has `aria-current="step"`) with the actions under it, then Details, the lead ad
  (what was sent to Meta, as dots) and a History timeline.
- **Meta ads** (`marketing/meta/page.tsx`): the ad performance moved here from the old overview:
  period chips, spend, cost per lead and per new member, return on ad spend, a lead-to-member
  funnel and campaigns. Money figures need `dashboard.financials`, as before. The connection
  details come after. The confirm step shows no form while the gym is read-only.
- **Lead forms, WhatsApp, Announcements, Home banners**: panels and dots; switches use the good
  colour. WhatsApp's usage table has *This month* and *Last month* chips.
- **Shop** (`shop/`): order status chips with counts and an article card per order; products in a
  flush panel. Shop keeps its Orders and Products tabs.
- **Studio** (`studio/page.tsx`): an on/off switch, figures, the plan ticks ("Half-yearly
  Standard, 6 months") and the most watched videos.

### Copy rules applied in part 3

No middle dots or spaced dashes in the interface: lists of facts take commas, and a missing value
is said in words ("None yet", "Not covered", "Never"). The e2e specs were updated where they quoted
the old wording (`marketing.spec.ts`, `marketing-meta.spec.ts`, `studio.spec.ts`, `live.spec.ts`).

### Tests added in part 3

- Unit: `tests/unit/web-hubs.test.ts` (grouped tabs, longest match), `web-shares.test.ts`,
  `web-classes.test.ts`, `web-leads.test.ts`.
- Integration: `tests/integration/marketing-leads.test.ts` (board cards carry the goal and the
  preferred time).

## Part 4: Setup and everything else

Design: [superpowers/specs/2026-12-27-web-redesign-part4-design.md](superpowers/specs/2026-12-27-web-redesign-part4-design.md).
Plan: [superpowers/plans/2026-12-27-web-redesign-part4.md](superpowers/plans/2026-12-27-web-redesign-part4.md).

Part 4 restyles every page the first three parts left: the Setup hub, Notifications, Deletion
requests, the sign-in and account pages, the public pages and the platform admin. No features or
data were added, and every write still sits behind the same guards
(`ctx.access.writable && !ctx.supportSessionId` plus the permission).

### Shared pieces

| Piece | Where | Use |
|---|---|---|
| `gymStatusView`, `subscriptionStatusView` | `@/domain/status-views` | A gym's or subscription's status as a word and a tone (Active good, Trial or Trialing info, Suspended or Past due or Expired warn, Cancelled bad). Unknown values fall back to `humanizeEnum` ("PAST_DUE" reads "Past due") with a neutral tone. |
| `periodText` | `@/domain/status-views` | The plan period as a sentence: "Trial ends 3 Jan 2027, 7 days left", "Period ended 2 Dec 2026", "No active period". |
| `usageSummary` | `@/domain/plan-limits` | A usage meter's width and words: "12 of 50", "48 of 50, almost full", "50 of 50, limit reached". The width is capped at 100%, and a limit of 0 shows a full meter. |
| `GymStatusDot`, `SubscriptionStatusDot` | `src/components/status-dots.tsx` | The old status badges as `StatusDot`s (the file was `status-badges.tsx`). |

### Setup

- **Staff** (`staff/page.tsx`): a team grid (`aria-label="Staff"`), one card per person with the
  avatar, role, contact, then *Clients* for trainers (with *Assign clients* for managers), *Classes
  ahead* and *Last sign-in*. Waiting invitations sit in a panel below. The header says how many of
  the plan's staff accounts are used.
- **Staff member** (`staff/[staffId]/page.tsx`): a header card (avatar, role, a Removed dot, contact,
  specialties as chips, role control and Remove), then Profile, Upcoming classes, Clients
  (`#clients`, so *Assign clients* lands on it) and Shifts. Trainers looking at their own page get
  no back link; removed staff get no controls.
- **Settings** (`settings/page.tsx`): sections are `Segmented` links with the same labels and
  `?tab=` values; an unknown tab falls back to Gym profile, and sections the plan or the role does
  not allow stay hidden. Each section is a panel. Attendance devices show their state as a dot
  (Online, Offline, Waiting for first call, Turned off) and missing facts as "Not yet". Online
  payments shows Live or Test mode as a dot, numbered setup steps and the webhook warning in warn
  colours.
- **Plan & billing** (`billing/page.tsx`): the plan card (the plan name as the figure, a dot for
  Free trial, Active or Read-only, the period sentence and the features), Usage meters beside it
  and the subscription history as a flush panel. `UpgradeNotice` uses the warn colours.
- **Audit log** (`audit/page.tsx`): the filter form (`aria-label="Filter the audit log"`), the
  table in a flush panel, Support as a warn dot, a missing IP as "Not recorded".

### Other gym pages

- **Notifications**: `Segmented` Unread (with the count) and All; a flush panel list
  (`aria-label="Notifications"`). Unread rows have a dark icon chip and a "New" dot, with no row
  tint. They can still be marked read on a read-only gym, but not in a support session.
- **Deletion requests**: one card per request (`aria-label="Deletion requests"`) with a dot
  (Waiting warn, Erased neutral, Rejected bad) and the details as a sentence.

### Sign-in, account and public pages

- **Login**: the brand side uses the hero colour and is exactly one screen tall on large screens
  (nothing scrolls or is cut off). Between the logo and the headline: `FeatureCards`
  (`src/components/auth/feature-cards.tsx`), four product features that slide down a place every
  2.5 s, each icon with its own motion, over `GymScene` (`gym-scene.tsx`), a line-art gym with
  breathing lamps, falling light, drifting dust and a mirror sheen. Both sit still with reduced
  motion. On windows under 760 px tall (`short:` variant) the type and spacing tighten and two cards
  show; only under 470 px (`tiny:`) do the cards and the gym step aside. The cards name features
  only, never members or amounts, since the page is public. The sign-in notice and `callbackUrl` behave as before.
- **Choose a gym** (`select-gym`): gyms as cards (`aria-label="Your gyms"`) with the brand-colour
  initials and the role; a platform admin panel only for super admins; *Account & security* as its
  own link. The `/g/<slug>` path is no longer shown, since gyms live on their own subdomains.
- **Account & security**, signup and confirm pages: panels, the member avatar, plain links.
- **Public pages**: the join page, the online payment page (amount as the figure, test mode in warn
  colours), the legal pages (draft notice in warn colours, section headings in the section style,
  the footer as a sentence and a row of links) and the Meta pages ("GymPilot for {gym}").

### Platform admin

- The admin nav is `Segmented` links (`aria-label="Platform admin"`) with the waiting trial
  requests as a count.
- **Overview**: a `FigureStrip` (MRR leads; the Gyms hint reads "N active, N trial, N suspended,
  N cancelled") and chart panels.
- **Gyms**, **Gym page**, **Plans**, **Support access**, **Audit log**: panels, status dots, sentences
  for missing values ("No subscription", "No email", "No end date", "Not recorded").
- **Trial requests**: `Segmented` status filter, one card per request, and a request page with the
  contact and gym details, the request history and private notes.

### Copy rules applied in part 4

The same as part 3: no middle dots or spaced dashes, missing values said in words, no all-caps.
`tests/e2e/admin.spec.ts` was updated for the Gyms hint.

### Tests added in part 4

- Unit: `tests/unit/web-setup.test.ts` (`humanizeEnum`, `gymStatusView`, `subscriptionStatusView`,
  `periodText`, `usageSummary` including at, over and a limit of 0).

## Sign-in page: About, Help and Book a demo (2026-12-27)

Design: `docs/superpowers/specs/2026-12-27-signin-help-demo-design.md`.

- **Public bar** (`src/components/public/public-nav.tsx`) above the sign-in card: *About GymPilot*,
  *Help* and a *Book a demo* button. On phones it also carries the GymPilot mark (the card no longer
  does); on large screens the mark stays on the dark panel. Under the card: "Request a free trial or
  book a demo".
- **/about**, **/help**, **/demo** (`src/app/(public)`) share `PublicPage`: the bar with the mark
  and *Sign in*, and a footer with the company, info@aatralx.com (`LEGAL.helpEmail`), the legal
  links and the credit. They are main-site pages (`SHARED_PATHS`): on a gym subdomain they redirect
  to gympilot.aatralx.com.
- **About** names features only, grouped (front desk, money, classes and training, the members'
  app, growing the gym, for owners). Nothing about WhatsApp or lead ads until Meta approves them.
- **Help** is a list of questions (`<details>`), each answer checked against the app. Staff have no
  web "forgot password" yet, so that answer says to write to info@aatralx.com.
- **Book a demo** saves a `DemoRequest` through `demo_request_create` (SECURITY DEFINER; RLS
  forced; platform admins read and update only). A second press with the same email within a day
  returns the first request. Limited to 5 an hour per network (`RATE_LIMITS.demoPerIp`). The team is
  emailed at `TRIAL_REQUEST_NOTIFY_EMAIL` (if set) and the visitor gets an acknowledgement; both best
  effort.
- **Platform admin, Demo requests**: *To call* and *Contacted* tabs, a count of new ones on the
  admin nav, *Mark contacted* (records who and when) and *Back to new*. Audit actions:
  `demo_request.create`, `demo_request.contacted`, `demo_request.reopened`.
- Tests: `tests/unit/demo-request.test.ts`, `tests/integration/demo-requests.test.ts`, and the
  subdomain redirects in `tests/unit/gym-host.test.ts`.
