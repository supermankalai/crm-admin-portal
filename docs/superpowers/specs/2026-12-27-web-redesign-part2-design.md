# Web redesign part 2: Members and Money

Date: 2026-12-27. Branch: `feat/web-redesign` (after part 1, c0f4b2b).
Builds on [2026-12-27-web-redesign-design.md](2026-12-27-web-redesign-design.md); everything there still holds.

**Approval.** After part 1 the owner asked to "change all the screens to the new version design with
animation and transitions and a more premium look". I proposed four phases; the owner said "keep
the branch, start phase 2". Phase 2 is Members and Money plus the shared motion. Members follows
the approved canvas ("GymPilot web redesign preview", MembersV2). Money has no mockup: I design
it in the same style and the owner redirects from the screenshots at the end of the phase.

## Why

The shell and the Desk now look premium; the pages people use most after the Desk (members, taking
money) still look like an admin template inside the new shell. The owner wants every screen to feel
like the new version, with motion and transitions.

## Goals

1. **Shared motion, built once.** Every later phase reuses it.
   - A sliding pill for the hub tabs and for filter chips. One hook measures the active item and
     re-measures on resize and when the font finishes loading (also fixes the dock pill drift,
     part 1 deferred minor).
   - Staggered rise-in for rows and cards (`animate-rise-in` with `--i`), only for the first 12 items
     so long lists don't wait.
   - The member panel slides in when you switch members; the list beside it stays still.
   - Dialogs and menus open with fade, 96% scale and a 4px rise in 180 ms, on the same easing curve
     as the page entry.
   - Shimmer skeletons (`loading.tsx`) while Members and Money pages load.
   - Clickable cards lift on hover (`lift`: 2px up, deeper shadow, 160 ms).
   - All of it is off under reduced motion (the global rule from part 1).
2. **Members split view** (the canvas).
   - Header: "Members" (or "My clients" for trainers) with the count as a light figure; Import,
     Add member and the deletion-requests button as today.
   - Left card: search pill; filter chips with counts (All, Active, Ending, Expired, Frozen, No
     membership, Trial visitors); a sort menu (newest, name, member number); rows with photo or
     initials, name, member number and a status dot with words; 25 at a time with "Show more".
   - Right: the open member's profile. With no member open: a members overview, "Renew this week"
     (ending within 7 days, not renewed) and "Joined recently".
   - Switching members keeps the list's scroll, search and filter; only the right side changes.
   - Under the `lg` breakpoint the list and the member are separate screens: `/members` is the list,
     `/members/<id>` is the member with a "Members" back link.
   - Search, filter and sort update the address quietly (no page reload), so reload and sharing keep
     them. `?status=ending` works as a link; the Desk's "ending this week" figure links to it.
   - **Ending** means active today, ending within 7 days, and nothing queued after it: the same rule
     as the Desk.
3. **Member profile** (the right panel).
   - Header: photo, name, a status line (dot and words, member number, phone, trainer, last visit),
     Renew or Sell membership, and the existing More menu (edit, photo, delete).
   - Health note banner as today.
   - Tabs: Overview, Memberships, Payments, Attendance, Notes, Details. Contact and emergency
     details move to Details.
   - Overview:
     - Membership: a ring of days left out of the plan's length, plan name, dates, a line for
       frozen / cancelling / renewal already queued, and "Renew for ₹X" (the current price).
     - Attendance: the last 26 weeks, one cell per day, visit days in the gym colour, today ringed;
       "N visits in December, usually 6–7 AM". A text summary for screen readers.
     - WhatsApp: the last 3 messages with their status.
     - Recent payments: the last 3 as figures, and "Nothing due" or "₹X due" (payments.view only).
     - PT packages as today.
   - Details: contact, emergency contact, member app, WhatsApp consent and full history, attendance
     devices, trainer.
4. **Add, edit, import.** Same fields and rules. Add and edit open in the right panel; import uses
   the full width.
5. **Money.**
   - Payments: a summary card with net received as the big figure, then received, refunded and the
     number of payments, and a "by method" share bar with a legend; range chips (This month,
     Last 30 days, Last 90 days, Custom); the method filter; a cleaner table.
   - Invoices and online purchases: status chips (with counts where the service has them) and the
     outstanding total.
   - Sell membership: plans as selectable cards, the payment choice as chips, and a receipt-style
     summary that stays in view.
   - Invoice detail: a receipt layout (status, amount due, lines, payments, actions).
   - Membership plans: a grid of plan cards instead of a table.
   - Reports: a figure strip instead of four tiles, range chips, charts restyled (bars at most 24px,
     4px rounded tops).
6. **Part 1 minors folded in:** dock pill drift; command-search group headings.

## Non-goals

- New business features. The members overview and the attendance calendar are read-only views of
  data the gym already has.
- The WhatsApp button from the canvas (click-to-chat needs its own rules; deferred as in part 1).
- Classes, Grow and Setup pages (phases 3 and 4) and the mobile app.

## Anti-goals

- **Losing anything.** Every field, tab, filter and action on today's Members and Money pages stays
  reachable.
- **Motion that slows work.** Rows are clickable at once; no entrance is longer than 480 ms; typing in
  search only cross-fades the list.
- **Money for the wrong people.** The same permission rules as today: payments and invoices need
  `payments.view`, selling needs `payments.record`.

## Decisions

### Members data

- `MEMBER_STATUS_FILTERS` gains `ending`. `statusWhere("ending")` = a membership active today with
  `endDate` within 7 days, and no upcoming membership.
- List rows gain `prospect` and `renewed` (a later, non-cancelled membership exists). Row wording
  comes from a pure `memberRowStatus(row, today)` → `{ tone, text }`:
  trial visitor; no membership; expired; frozen; starts on a date; renewed; cancelling; last day /
  N days left (warn at 7 or fewer); N days left.
- `memberFilterCounts(ctx)`: one count per chip, with trainer visibility.
- `listMembersAction`: the members list as a server action (`members.view`), same filters as the page.
- `membersOverview(ctx)`: ending within 7 days and not renewed (up to 8, soonest first) and the 5
  most recent joiners.
- `memberVisitDays(ctx, memberId)`: local dates and hours of allowed check-ins in the last 182 days.
  Pure helpers: `visitCalendar(days, today, weeks)` and `usualVisitTime(hours)`.

### Routes

- `members/layout.tsx` (server) loads the first page of the list and the counts and renders a client
  `MembersBrowser` around the pages. `members/template.tsx` gives the right panel its slide-in.
- **Approaches considered for the split view:**
  1. Layout with a client list (chosen). The list keeps its scroll and filters while members change;
     costs one server action and some client state.
  2. Each page renders list and member on the server. Simplest, but every click re-renders and
     re-scrolls the list, and the whole page animates.
  3. A parallel `@list` route. Server-rendered and persistent, but its slot and default rules are easy
     to break on reload; not worth it here.

### Money figures

- Headline figures use `formatMoneyFigure`: whole units when there are no paise, two decimals when
  there are. Tables keep `formatMoney`.
- The "by method" bar uses the chart palette in a fixed method order, with a legend (dot, name,
  amount) so colour is never the only cue.

## Constraints

As part 1: Next.js 16 page files export only their default and config; data stays in services
behind tenant and permission checks; text contrast at least 4.5:1; keyboard focus visible; no merge or
deploy without the owner's go-ahead; never reseed the dev database.

## Left to the builder

Icons, empty-state copy, spacing within the type scale, and how chips wrap on phones.
