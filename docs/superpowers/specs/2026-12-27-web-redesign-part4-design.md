# Web redesign part 4: Setup and everything else

Date: 2026-12-27. Branch: `feat/web-redesign` (after part 3, f8490a3).
Builds on [part 1](2026-12-27-web-redesign-design.md), [part 2](2026-12-27-web-redesign-part2-design.md)
and [part 3](2026-12-27-web-redesign-part3-design.md); everything there still holds (type scale,
tokens, panels, chips, status dots, motion, money figures, copy rules).

**Approval.** After part 3 the owner said "keep the branch, start phase 4". Phase 4 is every page the
first three parts did not restyle. None has a mockup: I design them in the same style and the owner
redirects from the screenshots at the end.

## Why

Desk, Members, Money, Classes and Grow now look like the new version. The Setup hub (Staff,
Settings, Plan & billing, Audit log), Notifications, Deletion requests, the sign-in pages, the
member-facing public pages and the platform admin still use the old template: badges for status,
dashes for missing values, "a · b" meta lines, raw amber/emerald colours, plain cards. The owner
asked for every screen in the new style.

## Goals

1. **Staff** (`/staff`): a team grid instead of a table. Each person is a card (initials avatar,
   name, title, role, contact, then *Clients* for trainers, *Classes ahead*, *Last sign-in*), linking
   to their page. Managers still get "Assign clients" on trainer cards. Waiting invitations in a panel
   below. The header says "N of M staff accounts on your plan." and how many invitations are waiting.
2. **Staff member page**: a header card (avatar, name, role, Removed dot, email and phone, specialties
   as chips, role control and Remove on the right), then panels: Profile, Upcoming classes (class
   colour dot, day, time, class, room), Clients, Shifts.
3. **Settings**: sections as `Segmented` chips (links, same labels); every section a `Panel`.
   - Locations: one panel per location, hours form inside, edit in the panel action.
   - Devices: status as a dot (Online good, Offline bad, Waiting for first call warn, Turned off
     neutral), facts as a definition grid with missing values in words, the held-removals box and the
     clock warning in warn tokens, the two tables as flush panels.
   - Online payments: panels, Live/Test as dots, the switch styled like the other switches
     (`peer-checked:bg-good`), the webhook warning in warn tokens.
   - The currency option reads "INR, Indian rupee" (no spaced dash).
4. **Plan & billing**: a plan card (plan name as the figure, a dot for Free trial / Active /
   Read-only, "Trial ends 3 Jan 2027, 7 days left", the included features), a Usage panel with
   meters that reveal on load and say "48 of 50, almost full" / "50 of 50, limit reached", and the
   subscription history as a flush panel with status dots and "No change" instead of a dash.
5. **Audit log**: filters in a toolbar card, the table in a flush panel, Support as a warn dot, a
   missing IP said as "Not recorded".
6. **Notifications**: `Segmented` Unread (count) / All; the list in a flush panel; unread rows marked
   with a dot and the word "New" in normal case.
7. **Deletion requests**: one card per request with a status dot (Waiting warn, Erased neutral,
   Rejected bad), the meta line as a sentence, no dashes in the action copy.
8. **Sign-in and account pages**: the login page's brand side becomes the Desk hero (dark hero
   colour, the gym buddy, the headline); Choose a gym lists gyms as cards with the brand-colour
   avatar and the role as quiet text; Account & security, signup, invite and confirm pages use panels
   and plain links.
9. **Public pages** (join page, online payment page, app invite, legal pages): tokens and panels; no
   " · " meta lines.
10. **Platform admin**: overview figures as a `FigureStrip`, statuses as dots (gym, subscription,
    trial request, support session), panels, no dashes; the admin nav as `Segmented` links.

## Non-goals

- New features or data. Every figure already exists in a service.
- The mobile app; the poster print page (it is laid out for paper).
- Fixing the deferred minors from parts 2 and 3 (the owner has not asked).

## Anti-goals

- **Losing anything.** Every tab, filter, figure, action, dialog and hint on today's pages stays
  reachable.
- **Writes on read-only gyms.** The existing `ctx.access.writable && !ctx.supportSessionId` guards
  (and `readOnly` props) and permissions stay exactly as they are. Notifications can still be marked
  read on a read-only gym, but not in a support session.
- **Motion that slows work.** No entrance over 480 ms; reduced motion respected.

## Decisions

- Status words to tones live in one pure module, `packages/shared/src/domain/status-views.ts`
  (gym, subscription), with a fallback that turns an unknown enum like `PAST_DUE` into "Past due".
  `GymStatusBadge`/`SubscriptionStatusBadge` become `GymStatusDot`/`SubscriptionStatusDot`.
- Usage meter text and width come from a pure `usageSummary(used, limit)` next to `usageLevel`.
- Staff as cards, not a table: a gym has at most a few dozen staff, the cards carry the same facts,
  and the page reads as "your team" rather than a user admin screen.
  *Approaches considered:* (1) team cards (chosen); (2) a flush-panel table like Members, which scans
  faster for large teams but looks like the old page; (3) a split view like Members, overkill for a
  page whose detail is one click away.
- Settings sections stay as query-string tabs (`?tab=`), shown as `Segmented` links, so existing
  links and the e2e "Locations & hours" link keep working.

## Constraints

As parts 1 to 3: Next.js 16 page files export only their default, `metadata` and route config; data
stays in services behind tenant and permission checks; text contrast at least 4.5:1; keyboard focus
visible; no merge or deploy without the owner's go-ahead; never reseed the dev database.

## Left to the builder

Icons, empty-state copy, spacing within the type scale, how cards wrap on phones, which admin
figures lead the strip.
