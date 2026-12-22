# Member home screen

The member app opens on **Home**: the member's plan at a glance, the gym's promo banners, the
latest announcements and a progress chart. Owners and managers run the banners from the web.

Design: [superpowers/specs/2026-12-22-member-home-design.md](superpowers/specs/2026-12-22-member-home-design.md).

## What a member sees, top to bottom

1. **Top bar**: gym logo, "Hi, <first name>", a bell with the unread count (opens Notifications)
   and, when the gym has a shop (`gym.shop || gym.shopOrders`), a cart with the item count.
2. **Member card**: name and number, plan name, days left ("Frozen" or "No active plan" when that
   applies), visits this month and the next booked class. Buttons: *Check-in card* (the QR card)
   and *Renew plan* (a sheet with the gym's phone and address; renewing is at the desk for now).
3. **Banners**: swipe between them; page dots are buttons ("Show offer 2 of 3"). They move on by
   themselves every 6 seconds only when the phone's *reduce motion* setting is off, and stop for a
   while after a touch. A product banner's *Add to cart* adds straight away, or asks for the flavour
   or size first.
4. **Gym shop** link (when products are on show).
5. **Announcements**: the latest two; *See all* opens the list. Opening one from Home scrolls to it
   and marks it.
6. **Your progress**: a *Weight / Visits* switch. Weight comes from progress entries (no entries:
   *Log your weight*); visits are check-ins per week for the last 8 weeks, gym time.

Each section loads and fails on its own, so one broken request never blanks the screen. Pull to
refresh reloads everything. Offline, the last saved data stays with the usual offline banner.

**Tabs (members):** Home, Classes, Workouts, Shop *or* Progress, More. The fourth tab is *Shop*
when the gym's shop is on show, otherwise *Progress*. The other one stays reachable (Progress from
Home and More; Shop from Home and More → Gym shop). The check-in card is reached from Home and More.

## Banners

| Kind | What the owner fills in |
|---|---|
| Designed for me | Label (optional, 24), title (2–60), line (optional, 90), colour: *Gym colour*, *Dark* or *Sunny yellow* |
| My image | JPEG, PNG or WebP up to 2 MB (wide, 2.4 : 1 works best) and a description for screen readers (2–120) |

Both have **When tapped** (nothing, a shop product, the gym shop, classes or an announcement), an
optional button text (defaults: *Add to cart*, *Shop now*, *See classes*, *Read more*), and optional
**Show from / Show until** dates (gym-local days, both inclusive).

Rules:

- Every member of the gym sees the same banners, in the order set on the web (move up / down).
- At most **5** banners can be on at once. Scheduled banners count; ended or switched-off ones
  don't. The check locks the gym's banner rows, so two people switching banners on at the same
  moment can't pass the limit.
- A banner is **live** when it's on, not deleted, today is within its dates, and its target can
  still be shown: the product is visible and not archived and the plan has the shop; the
  announcement exists and is for members or everyone. Otherwise members don't see it and the web
  list says why (*Hidden: product not in the shop*, *Hidden: announcement removed*, *Hidden: shop
  not in your plan*, *Hidden: no image yet*).
- Colours of designed banners come from one shared function (`bannerColors`), so the web preview
  and the app match; text on the gym colour is white or near-black, whichever has more contrast.
- Deleting a banner deletes its image file. Replacing an image deletes the old file.
- No personal details of members in banner images.

## Who can do what

| | Owner | Manager | Front desk | Trainer | Member |
|---|---|---|---|---|---|
| Manage banners (`banners.manage`) | ✓ | ✓ | | | |
| See live banners in the app | | | | | ✓ |

Writes are refused while the gym is read-only or in a support session. The database (FORCE RLS)
only lets members read live, not-deleted banners of their own gym and those banners' images.

## API (member token)

- `GET /api/mobile/v1/member/home/banners`: live banners in order, with a signed 5-minute image
  link and a stable `imageKey` for caching; product banners include the product's id, name, price,
  options and stock.
- `GET /api/mobile/v1/member/home/summary`: `planName`, `state` (`active`, `frozen`, `none`),
  `daysLeft`, `visitsThisMonth`, `nextClass`.
- `GET /api/mobile/v1/gym` also returns the gym's `phone` and `address` for members.

## Where the code lives

| What | Where |
|---|---|
| Rules (status, cap, colours, button text) | `packages/shared/src/domain/banners.ts` |
| Form validation | `packages/shared/src/validation/banners.ts` |
| Table and RLS | `prisma/schema.prisma` (`HomeBanner`), migrations `20261223100000_home_banners`, `20261223100100_home_banner_images` |
| Staff services | `src/server/services/banners/` |
| Member services | `src/server/services/member-home.ts` |
| Web page | `src/app/g/[gymSlug]/banners/` |
| API routes | `src/app/api/mobile/v1/member/home/` |
| App screen | `mobile/src/app/(app)/home.tsx`, `mobile/src/components/home/` |
| Tabs | `mobile/src/nav/tabs.ts` |

Tests: `tests/unit/banners-domain.test.ts`, `tests/integration/banners-rls.test.ts`,
`home-banners.test.ts`, `member-home.test.ts`, `mobile-home.test.ts`,
`tests/e2e/home-banners.spec.ts`, `mobile/tests/home.test.tsx`.
