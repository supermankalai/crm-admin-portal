# Web app redesign: dock, command search and a new Desk

Date: 2026-12-27. Branch: `feat/web-redesign` (cut from `fix/web-light-default`).
Preview the owner approved: design canvas "GymPilot web redesign preview", Version 2 with the premium look.

## Why

The owner wants the web app to stop looking like a standard admin template. It should look premium and modern, and feel different to use: no sidebar, one font and one type scale everywhere, light motion, a dashboard with a 2D animation, and a chart that shows the gym's progress in a positive way.

The owner's words: "start build, add animation if possible, everywhere should be same font and size, more professional, give the different experience to the gym owner, add some 2D animated in the dashboard, one chart should show positive of the gym".

## Goals

- **One font and one type scale on every page.** The font is Archivo, served by `next/font`. The scale is page title, section title, body, label and figure.
- **A premium look shared by every page.** It comes from design tokens and the shared UI components, so all ~72 pages change at once without editing each page:
  - soft grey canvas and white cards with large radius and soft shadows
  - black ("ink") main buttons
  - statuses shown as a dot plus text
  - large light figures
- **A new shell:**
  - top bar with gym switcher, command search, bell and account menu
  - floating glass dock at the bottom with up to six hubs: Desk, Members, Money, Classes, Grow, Setup
  - a tab strip for the pages inside the current hub
  - no sidebar
- **Command search.** Ctrl/⌘+K or "/" opens it. It searches members and lists the pages and actions the user is allowed to open.
- **Motion, used sparingly:**
  - pages fade and rise on navigation
  - Desk figures count up and the chart draws in
  - the dock and buttons respond to hover and press
  - everything is off under `prefers-reduced-motion`
- **A new Desk (dashboard):**
  - dark hero card with greeting, live figures, check-ins by hour and a looping 2D gym character
  - "Your gym's progress" chart that leads with a real positive trend
  - "At the door" (today's check-ins with flags)
  - "Classes today" timeline
  - "To call today"
  - "This month so far"

## Non-goals (this part)

- **Layouts of other pages.** Members split view, member profile, and the Money/Classes/Grow/Setup hub pages are parts 2 and 3. In this part they change only through tokens and shared components.
- **Mobile app.** Unchanged.
- **New features.** No new business features. In particular, no manual check-in on the web: it was removed earlier and attendance comes from the biometric devices. The preview's "Check in" button is dropped.
- **Birthday flags and WhatsApp buttons on Desk rows.** They need the birthday reminder work and phone decryption; deferred.

## Anti-goals

- **Faking positivity.** Every number and chart uses real data. "Positive" means choosing which real trend to lead with, never inventing or bending one.
- **Motion that gets in the way.** No looping motion except the Desk character. Nothing animates for people who ask for reduced motion.
- **Hiding pages from roles that use them today.** Every page a role can reach now stays reachable, through the dock, the hub strip or command search.

## Decisions

### Type and tokens (light; dark mode keeps working through the same tokens)

**Font:** Archivo, variable weight, `latin` + `latin-ext` subsets (latin-ext carries ₹).

**Type scale.** The custom utilities are named `type-*`, not `text-*`, because `tailwind-merge` would treat `text-*` as a colour and drop it.

| Utility | Size | Weight | Tracking | Use |
|---|---|---|---|---|
| `type-title` | 30px (26px under `sm`) | 650 | −0.025em | page `h1` |
| `type-section` | 17px | 650 | −0.015em | card and section titles |
| body | 14px | 400 | normal | everything else |
| `type-label` | 12.5px | 500, muted | normal | small labels |
| `type-fig` | (size set per use) | 300 | −0.035em | figures, with tabular numbers |

**Colours:**
- canvas `#F4F5F7`; card `#FFFFFF`; text `#101828`; muted text `#667085`
- border `#ECEEF2`; input border `#E4E7EC`; soft fill `#F2F4F7`
- primary is ink `#12161D` on white; focus ring `#2E6BE6`
- `--brand` is the gym's `brandColor` (GymPilot orange when unset). It is used only for small accents: gym mark, chart highlights, the active-hub dot, the "Now" line.

**Shapes:** `--radius` 14px (buttons and inputs 12px); cards 22px with shadow `0 1px 2px rgba(16,24,40,.04), 0 12px 32px -16px rgba(16,24,40,.12)`.

**Badges:** pill shaped. Status variants (success, warning, info, danger) show a coloured dot plus text on the soft fill.

### Hubs

| Hub | Pages (shown only when the role has the permission and the plan has the feature) |
|---|---|
| Desk | Dashboard |
| Members | Members (deletion requests are reached from Members, as now) |
| Money | Payments, Membership plans, Reports; invoices pages count as Money |
| Classes | Classes, My schedule, Personal training, Workout plans; live pages count as Classes |
| Grow | Marketing, Announcements, Home banners, Shop, Studio |
| Setup | Staff, Settings, Plan & billing, Audit log |

- Notifications stay on the bell. The notifications page belongs to no hub.
- A hub with no visible page is hidden.
- A hub's dock link goes to its first visible page.
- The tab strip shows only when the hub has two or more visible pages.
- Reports sits in Money (my call; the owner can move it).

### Command search

- **Opens with:** Ctrl/⌘+K, "/" (when not typing in a field), or the search pill.
- **Members section:** up to 5 matches from the existing member search (name, member number, phone, email), with each member's status. Shown only with `members.view`. Uses a server action and a 200 ms debounce.
- **Go to section:** the user's visible pages.
- **Actions section:** Add member, Record a payment, Schedule a class, Add a lead. Each is permission-checked and simply navigates to the existing page.
- **Keyboard:** ↑/↓ to move, Enter to open, Esc to close. Built with the combobox/listbox ARIA pattern.

### Desk

Hero (dark card, the one heavy element):
- **Greeting:** by the gym's local hour, using the user's first name: Good morning (5–11), Good afternoon (12–16), Good evening (17–21), "Working late" (22–4).
- **Live line:** "Live, updated <time>". The page refreshes itself every 90 seconds while the tab is visible.
- **Figures, counted up:**
  - check-ins today, compared with the usual count for this weekday by this hour
  - money collected today (financial permission only; otherwise "My clients" for trainers or "Active members")
  - memberships ending this week
- **Check-ins by hour:**
  - today's bars against "usual" for the same weekday
  - usual = average of the last 4 same weekdays, counting only weekdays that had any check-ins
  - hours shown: 5 AM to 10 PM, widened when check-ins fall outside
- **2D character:**
  - an SVG athlete doing alternating dumbbell curls, gently bobbing, with a heartbeat line
  - a sun or a moon behind, by time of day
  - decorative (`aria-hidden`), static under reduced motion

"Your gym's progress" card:
- Three stories, switchable with a segmented control:
  - **Members:** active members at each month end, last 6 months
  - **Revenue:** net monthly; financial permission only
  - **Visits:** check-ins per month
- **Picking the default:** the first story in that order that is going up.
  - Members: up = last point above first point.
  - Revenue and Visits: up = last full month above the month before.
- **Headlines when going up:** "+N active members since Jul" / "Revenue up 12% in Nov" / "18% more visits in Nov".
- **When none is going up:** the default becomes Visits shown cumulatively ("N workouts at your gym since Jul"). It only ever rises and is true.
- **New gym with no visits:** a friendly line: "This chart fills in as members join and train."
- **Each story's headline is honest when it isn't going up:** "N active members today" / "₹X collected in Nov".

Other Desk cards:
- **At the door:**
  - the 6 latest allowed check-ins today, visible members only
  - each shows name, time, plan with days left, and one flag. Flags in priority order: trial visitor, overdue invoice, ends within 3 days.
- **Classes today:**
  - today's sessions that aren't cancelled
  - past sessions dimmed, a "Now" line at the current time, booked/capacity
  - own classes only for trainers who manage only their own
- **To call today:** up to 6 people, linked to their profiles:
  - expired in the last 7 days and not renewed
  - overdue open invoices
  - ending within 3 days
- **This month so far:** net revenue month to date against the same span last month (financial permission only).
- **Trainer view:** the same layout with money removed and only their own clients and classes.

### Motion

- **Page entry:** a `template.tsx` under `g/[gymSlug]` fades and rises the page on navigation (240 ms).
- **Count-up:** a small client component (600 ms, ease-out); figures render statically on the server first.
- **Charts:** Recharts' built-in draw animation.
- **CSS keyframes** for the character, the live dot and the dock indicator.
- **Reduced motion:** a global `@media (prefers-reduced-motion: reduce)` rule turns all of it off.

## Constraints

- **Next.js 16:** page files export only their default and allowed config. Server data stays in services under `src/server/services`, behind the existing tenant and permission checks.
- **CSP:** `font-src 'self'` and `style-src 'self' 'unsafe-inline'`. `next/font` self-hosts the font, so no outside font requests are needed. Building needs internet access to fetch the font once; the production server has it.
- **Server memory:** the 2 GB server is tight, so the Desk auto-refresh is 90 s and only while the tab is visible.
- **Accessibility:**
  - visible keyboard focus
  - text contrast of at least 4.5:1
  - charts carry a text summary
  - the dock is a `nav` with `aria-current`
- **Merging:** no merge or deploy without the owner's go-ahead.

## Approaches considered

1. **Tokens first, then rebuild the shell and Desk, then other layouts in later parts** (chosen). Every page gets the new look on day one through the shared components. The riskiest new pieces (shell, Desk) get built and checked first.
2. **Rebuild page by page with new components.** Best final result per page, but the app would look half old and half new for weeks.
3. **Only reskin the existing sidebar layout.** Cheapest, but the owner rejected the sidebar pattern ("try different, think different").

## Left to the builder

- Exact icon choices and copy on empty states.
- Spacing details within the scale above.
- How the dock collapses on narrow phones (scrolls horizontally, labels stay).
