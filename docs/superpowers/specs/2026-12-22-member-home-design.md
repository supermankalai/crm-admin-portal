# Member home screen — design

Part 2 of the member-app roadmap (1 gym shop ✓, 2 home screen, 3 online plan payment with each
gym's Razorpay, 4 GymPilot Studio videos). Mockup: the "GymPilot member app – home screen"
design artifact (`Main.dc.html`).

## Why

Today a member opens the app on the Membership tab: a QR card and dates. The owner has no way
to reach members inside the app except announcements, and the shop is buried under More. The
home screen gives members one place that shows where they stand (plan, visits, progress, news)
and gives owners a shop window: promo banners that sell products and offers.

Success: a member opens the app and, without tapping, sees days left on their plan, the gym's
current offers and news, and their progress; one tap reaches the check-in card, the shop, the
cart, announcements and progress. An owner can put up a banner in under a minute.

## Goals

1. A **Home** tab, first for members, replacing the Membership tab.
2. **Top bar**: gym logo/name and greeting; notification bell with unread count; cart icon with
   item count (only when the gym has the shop).
3. **Member card**: name, member number, plan name, days left, visits this month, next booked
   class; buttons **Check-in card** (the existing QR screen) and **Renew plan**.
4. **Promo banners** made by owners/managers on the web, swiped on Home.
5. **Announcements**: the latest 2, "See all" → the existing announcements screen.
6. **Progress chart**: weight or visits per week, "Track progress" → the existing progress screen.
7. A **Shop** tab (when the gym has the shop) replacing the Progress tab.

## Non-goals

- GymPilot Studio videos (part 4). No video row on Home until Studio exists.
- Online renewal (part 3). "Renew plan" explains how to renew at the desk.
- Banner targeting by member group (user: "all members same banners, keep it simple").
- Banners linking to outside websites.
- Owners reordering or hiding Home sections.
- A "favourites" icon (in the mockup, but nothing uses it).
- Banner management in the staff mobile app (web only for now).

## Anti-goals

- Home must not get slower or flakier than the screen it replaces: a failing section must not
  blank the screen, and offline the last known content stays visible.
- Banners must never show another gym's content, and photos are served only to members of the
  gym (same rules as product photos).
- No personal data in banner images or push text.

## Decided

| Decision | Choice | By |
|---|---|---|
| Banner kinds | Both: **designed** (form → app draws it) and **image** (owner uploads artwork) | user |
| Audience | All members of the gym see the same banners | user |
| Build approach | **B**: Home composed of independent sections; reuse existing requests, add only what's missing | user |
| Tabs (member) | Home, Classes, Workouts, Shop (or Progress if no shop), More | my call, shown to user |
| Studio row | Left out until Studio is built | my call, shown to user |
| Renew plan | Opens a sheet: how to renew at the desk (online payment is part 3) | my call, shown to user |
| Banner tap targets | Shop product (with Add to cart), the shop, classes, an announcement, or nothing | my call, shown to user |
| Live banners | Max 5 at once, owner-set order, optional start/end dates | my call, shown to user |
| Plan gating | Banners in every plan; no new plan flag | my call, shown to user |

## Approaches considered

- **A. One "home" request returning everything** — one round trip, but duplicates the logic of
  announcements, progress and notifications, and one failure fails the whole screen.
- **B. Independent sections (chosen)** — reuses tested requests and caches; each section has its
  own skeleton/error; two new requests only. ~5 parallel small requests on open.
- **C. Server-driven layout** — owners rearrange sections; far more work, nobody asked. Dropped.

## How it works

### Banners (new)

Table `HomeBanner` (tenant table, gymId, standard RLS like other tenant tables; members read
live banners of their own gym through a member policy):

- `kind`: DESIGNED | IMAGE
- designed fields: `label` (≤24, optional), `title` (≤60, required for DESIGNED), `subtitle`
  (≤90, optional), `theme`: one of a few fixed themes (e.g. BRAND, DARK, SUNNY) — fixed so text
  always has enough contrast
- `imageFileId` (FileAsset kind HOME_BANNER, required for IMAGE; JPEG/PNG/WebP, ≤2 MB, checked by
  bytes; wide image, suggested 1200×600) plus `altText` (required for IMAGE, for screen readers)
- `action`: NONE | PRODUCT | SHOP | CLASSES | ANNOUNCEMENT, with `productId` / `announcementId`
  when needed; `buttonText` (≤20, optional; default by action, e.g. "Add to cart", "Shop now",
  "See classes", "Read more")
- `startsOn` / `endsOn` (gym-local dates, optional), `sortOrder`, `isActive`, `deletedAt`
- At most **5** banners can be active at once (checked on save/activate).
- A banner is **live** when active, not deleted, today (gym-local) within its dates, and its
  target still makes sense (product action needs the shop in the plan and the product visible and
  not archived; otherwise the banner is skipped for members, and the web list shows why).

Permissions: new `banners.manage` for OWNER and MANAGER. Writes respect read-only/support mode
like everything else.

Web: **Home banners** page (`/g/<slug>/banners`, in the nav near Announcements): list with live
status ("Live", "Scheduled", "Ended", "Hidden: product out of the shop"), on/off switch, move up
/down, edit, delete; form with a live preview of the designed banner or the uploaded image.

Member API: `GET /member/home/banners` → live banners in order, with a signed image URL for
IMAGE banners and, for PRODUCT actions, the product's id, name, price, options and in-stock flag
(so "Add to cart" can open the option picker without another request).

### Member card numbers (new)

`GET /member/home/summary` → `{ planName | null, daysLeft | null, visitsThisMonth, nextClass:
{ name, startsAt } | null }` — from the current membership, CheckIn rows in the gym-local
calendar month, and the next upcoming booked (not waitlisted, not cancelled) class. Days left
counts gym-local days to the membership end; null with no current membership (the card then
says "No active plan" and Renew explains joining at the desk).

### Reused

- Name and member number: `memberCard` (already cached for the card screen).
- Announcements: `announcements` (first 2).
- Unread count: existing inbox unread query.
- Progress: `memberProgress` weights; visits per week from `memberAttendance` (last 8 weeks).
  The chart switch is **Weight / Visits** (mockup said "Workouts"; visits apply to every member,
  workout completions only to members with a trainer plan — my call). No weight entries → the
  chart shows an empty state with "Log your weight" → progress log screen.
- Cart count: `useCart()`; shop flag: `gym.shop` / `gym.shopOrders` from the Shop part.

### Mobile

- New `home` tab first for MEMBER: `TABS_BY_ROLE.MEMBER = ["home", "classes", "workouts",
  "shop" | "progress", "more"]` — "shop" when the gym's shop is on show, otherwise "progress".
  The membership card screen stays reachable from Home (Check-in card) and More; Progress from
  Home and More. Staff tabs don't change.
- Home sections each have their own skeleton, error line with retry, and offline behaviour (last
  cached data + the existing offline banner). Pull to refresh reloads all sections.
- Banners: horizontal swipe with page dots (accessible: each banner is a button with a label;
  dots are buttons "Show offer 2 of 3"); auto-advance only if the system "reduce motion" setting
  is off, and pauses when touched. "Add to cart" on a product banner adds directly, or opens the
  existing option sheet when the product has options.
- Brand colour: the gym's brand colour replaces the mockup's orange (as elsewhere in the app).

## Constraints

- Next.js 16 conventions (read `node_modules/next/dist/docs/` before pages/routes), Prisma 7,
  FORCE RLS, `gymAction` for web actions, `mobileRoute` + contract schemas for the API, dates as
  ISO strings; the mobile API matrix and the isolation matrix must cover the new endpoints/table.
- Migrations via `npm run db:migrate`; never db:seed on dev or prod. New enum values can't be
  used in the migration that adds them.
- Accessibility: 44 pt touch targets, labels on icon buttons, text contrast on designed themes.

## Settled after the builder check (my calls)

1. **Announcement target.** The banner picker lists announcements whose audience is EVERYONE or
   MEMBERS. The banner is live only while that announcement exists and members can see it.
   "Read more" opens the announcements screen scrolled to that announcement (route param `id`).
2. **Plan and visits** reuse the existing rules in `src/server/services/member-app.ts`
   (`currentMembership`, `daysRemaining`, as the card and renewal reminder already do), so Home
   and the Membership screen always agree. A frozen plan shows "Frozen" instead of the days left.
   Visits this month count every check-in row of the member in the gym-local calendar month,
   which is the same count as the attendance screen.
3. **Tabs.** `tabsFor(role, gym)` decides the fifth member tab at runtime. It shows "shop" when
   `gym.shop` is true (the plan has the shop and at least one product is on show, the same flag
   as the Gym shop menu entry), and "progress" otherwise. Every route stays declared; the unused
   one is hidden (`href: null`). The cart icon follows `gym.shop || gym.shopOrders`.
   Product-banner eligibility is checked on the server.
4. **Card tab.** `card` stays as a route, hidden from the tab bar for members. `homeTab(MEMBER)`
   becomes `home`. Notification links that point at `/card/membership` keep working. Progress
   is reachable from Home and from a new More entry when it isn't a tab.
5. **Banner images** use a new `FileKind.HOME_BANNER` value (added in its own migration, then a
   policy migration, as the shop did) and are served through the existing signed file route,
   like product photos. Upload checks the bytes, up to 2 MB, with no resizing (the same as
   products). A banner owns its image: replacing or deleting the image removes the old file.
6. **The max-5 rule** counts active, not-deleted banners whose end date hasn't passed. Scheduled
   banners count; ended ones don't. It's checked inside the save transaction after locking the
   gym's banner rows (`SELECT … FOR UPDATE`), so two managers saving at once can't get past it.
7. **Renew plan** is always shown. With no online payment yet, it opens a sheet with
   "Renew at the front desk" plus the gym's phone (tap to call) and address when the gym has
   them; otherwise generic text.
8. **Offline.** Banner data is cached like other member data. Images use `expo-image` with disk
   caching (`cachePolicy="memory-disk"`) so they show offline. Signed URLs are cached by a stable
   key (file id) so an expired URL still finds the cached image.
9. **No notifications** are sent when a banner is created.
10. **Dates.** The gym has a `timezone` (default Asia/Kolkata). "Today" for banner dates and
    "this month" for visits use it.

## Left to the builder

Exact theme colours (must pass contrast), banner aspect ratio on screen, skeleton shapes, empty
copy, whether the summary request also returns the plan name or reuses `memberMembership`, the
exact place of "Home banners" in the web nav, test seeds.
