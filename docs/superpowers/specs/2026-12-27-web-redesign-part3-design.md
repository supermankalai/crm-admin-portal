# Web redesign part 3: Classes and Grow

Date: 2026-12-27. Branch: `feat/web-redesign` (after part 2, 92a099c).
Builds on [part 1](2026-12-27-web-redesign-design.md) and [part 2](2026-12-27-web-redesign-part2-design.md);
everything there still holds (type scale, tokens, panels, chips, status dots, motion, money figures).

**Approval.** After part 2 the owner said "keep the branch, start phase 3". Phase 3 is the Classes
and Grow hubs. Grow follows the approved canvas ("GymPilot web redesign preview", GrowV2). Classes has
no mockup: I design it in the same style and the owner redirects from the screenshots at the end.

## Why

Members and Money now feel like the new version; Classes, personal training, workouts and every
marketing page still look like the old admin template (stat tiles, plain cards, badges, dashes,
ghost-button week pickers). The owner wants every screen in the new style.

## Goals

1. **Grow navigation, as the canvas.** The Grow hub tabs come in three labelled groups:
   - *Find members*: Leads, Lead forms (managers), Meta ads.
   - *Talk to members*: WhatsApp, Announcements, Home banners.
   - *Sell more*: Shop, Studio.
   The marketing pages' own tab row goes away: each is now a hub tab. Group labels show on wide
   screens; on phones the row scrolls and the labels stay as quiet text.
2. **Leads page** (`/marketing`), the canvas page:
   - Period chips (Last 7 / 30 / 90 days) and a figure strip: new leads, trial visits, joined (with
     "N% of leads"), revenue from new joins (financial roles only), and *Where leads came from* as a
     share bar with a legend.
   - The lead board: one column per stage with a count, soft column background, lead cards (name,
     goal and time, follow-up line with a dot, source with a dot, age). Filters (search, source,
     handled by, stage in list view), Board/List chips, Export CSV, Add lead.
   - Below: *By source* (the table from today's overview), *Follow-ups due*, *Tracked automatically*.
   - `/marketing/leads` redirects to `/marketing` with the same query, so old links keep working.
3. **Meta ads** gains the ad performance that was on the overview (spend, cost per lead, cost per
   new member, return on ad spend, the funnel, campaigns) with its own period chips, above the
   connection details.
4. **Lead page, lead forms, WhatsApp, Meta confirm, announcements, home banners, shop, studio**:
   panels, status dots instead of badges, chips instead of hand-made pills, no dashes.
5. **Classes timetable**:
   - A week bar: previous / this week / next, the dates, and trainer and room filters as selects.
   - Seven day columns (stacked on phones); today's column highlighted; each class a card with a
     colour edge in its class-type colour, time, name, trainer, room, online marker and a fill meter
     (booked of capacity; amber dot and "Full" when full; struck through and "Cancelled").
   - Schedule a class, class types and rooms: the panel style.
6. **Class page**: a header card (colour edge, name, date and time, place, status line with dots),
   the booked list with avatars and status dots, and booking, waitlist and cancelled panels beside it.
7. **My schedule**: one panel per day, today first-class; shift, class and PT rows with dots.
8. **Personal training**: the overview as a figure strip and panels; clients, sessions and packages
   as panels with status dots; the client page as panels (goals with progress bars, measurements
   chart, sessions, packages, notes, photos).
9. **Workout plans**: status chips instead of underlined tabs; plans in a panel; the plan page as
   one card per day.

## Non-goals

- New business features or data. Every figure already exists in a service.
- WhatsApp or call buttons on lead cards (click-to-chat needs its own rules; deferred as before).
- Setup pages (phase 4) and the mobile app.
- Live call room internals (`LiveRoom`); only the page header changes.

## Anti-goals

- **Losing anything.** Every tab, filter, figure, action and dialog on today's Classes and Grow pages
  stays reachable.
- **Writes on read-only gyms.** The existing `ctx.access.writable && !ctx.supportSessionId` guards
  and permissions stay exactly as they are.
- **Motion that slows work.** Same limits as part 2 (no entrance over 480 ms).

## Decisions

### Hub tab groups

- `NavItem` and `HubItem` gain an optional `group` label. `buildHubs` passes it through; items of a
  hub keep their order.
- The active tab is the **longest** matching link (today it is the first), so `/marketing/forms`
  lights *Lead forms*, not *Leads*.
- `GYM_NAV`: *Marketing* becomes *Leads* (`marketing`, `leads.view`, feature `marketing`), plus
  *Lead forms* (`marketing/forms`, `marketing.manage`), *Meta ads* (`marketing/meta`, `leads.view`)
  and *WhatsApp* (`marketing/whatsapp`, `leads.view`), all feature `marketing`. Keywords move with
  them, so command search finds each page.

**Approaches considered for Grow navigation:**
1. Grouped hub tabs (chosen). Matches the canvas; one level of tabs; costs a nav change.
2. Keep *Marketing* as one hub tab with its own tab row. No nav change, but two rows of tabs and
   not what the canvas shows.
3. A Grow landing page with cards linking to each section. Adds a click to every page.

### Shared pieces

- `Panel` (`src/components/panel.tsx`): the part 2 panel (title, description, action, flush tables
  with aligned first and last columns), shared instead of copied per page.
- `ShareBar` (`src/components/charts/share-bar.tsx`): the part 2 method bar made general (label,
  value, display text). More than five parts fold the smallest into "Other". The payments page uses it.
- `WeekNav` (`src/components/week-nav.tsx`): previous / this week / next with the date range, as links.
- Status words come from small maps per page (stage, booking, session, order, banner, plan) to
  `StatusDot` tones.

## Constraints

As parts 1 and 2: Next.js 16 page files export only their default and config; data stays in services
behind tenant and permission checks; text contrast at least 4.5:1; keyboard focus visible; no merge
or deploy without the owner's go-ahead; never reseed the dev database.

## Left to the builder

Icons, empty-state copy, spacing within the type scale, which figures lead each strip, and how
columns wrap on phones.
