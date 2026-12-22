# Gym shop

Members order supplements, drinks, apparel and accessories in the app, then **collect and pay at
the front desk**. There is no online payment: the order is a reservation, and the money is
recorded when it's handed over. Web pages live under `/g/{gym}/shop`, server code under
`src/server/services/shop/`, shared rules in `packages/shared/src/domain/shop.ts`, and validation
in `packages/shared/src/validation/shop.ts`.

Design: [superpowers/specs/2026-12-22-gym-shop-design.md](superpowers/specs/2026-12-22-gym-shop-design.md).

## Who can do what

| | Owner | Manager | Front desk | Trainer | Member |
|---|---|---|---|---|---|
| See orders, mark ready, collect, cancel (`shop.orders`) | ✓ | ✓ | ✓ | | |
| Add and edit products, photos, switches (`shop.manage`) | ✓ | ✓ | read only | | |
| Browse, order, cancel own order before it's ready | | | | | ✓ |

The shop needs the plan flag **Gym shop** (`PlatformPlan.featureShop`; seeded on for Growth and
Pro). Without it, the web shows an upgrade note, the mobile API returns 403 and the app hides the
menu entries. The member app shows *Gym shop* only once at least one product is on show. Placing
and cancelling orders are refused while the gym is read-only.

## Order statuses

```
PLACED ──Mark ready──▶ READY ──Collected──▶ COLLECTED
   │                     │
   └──────Cancel─────────┴──▶ CANCELLED
```

- **Order placed**: the member ordered. They can cancel it themselves from the app.
- **Ready to collect**: staff packed it. The member gets an inbox alert and a push
  ("Your shop order is ready"). From now on only staff can cancel.
- **Collected**: staff choose how it was paid (cash, UPI / bank transfer or card, with an
  optional reference). One transaction creates an invoice ("Shop order #1001", tax-inclusive with
  the gym's tax rate, due today), records the full payment, and links the invoice to the order.
  It then shows in Payments, reports and the member's invoices like any other sale.
- **Cancelled**: by the member (while placed) or by staff (placed or ready, with an optional
  reason the member sees). Staff cancellations notify the member.

`canTransition()` in the shared domain is the single rule; the database trigger
`shop_order_non_staff_update_guard` makes sure a member can only ever move their own order from
PLACED to CANCELLED.

## Rules

- **Prices come from the server.** The app's cart (kept on the phone under `cart:<gym>`) holds
  only product ids, options and quantities. The cart check and the order use the current price;
  each order line keeps a copy of the name, option and price so later edits don't change it.
- **Limits** (`SHOP_LIMITS`): 20 lines, 20 of each item, 300-character note, 10 options per
  product, 5 open orders per member.
- **Problems per line**: no longer sold, not available right now (hidden), out of stock, choose an
  option, option not available. The cart shows them in red and blocks ordering until they're
  removed. Hidden and archived products look the same to members ("gone").
- **Order numbers** start at 1001 per gym, from `shop_next_order_number()` (GymCounter key
  `shopOrder`).
- **Collecting is claim-then-record**: the READY-guarded update claims the order first, so two
  desks pressing *Collected* at once can't create two invoices (the second is told the order was
  already updated).
- **Products are archived, not deleted.** Past orders keep their copy.
- **Photos**: JPEG, PNG or WebP up to 2 MB, checked by their bytes, stored as
  `FileKind.PRODUCT_PHOTO`. Members can read product photos of their gym only (RLS policy
  `member_read_product_photo`).

## Where the code lives

| Part | Files |
|---|---|
| Tables, RLS, functions | `prisma/migrations/20261222100000_gym_shop`, `…100100_gym_shop_photos`, `…100200_shop_item_position` |
| Products (staff) | `src/server/services/shop/products.ts` |
| Orders (staff) | `src/server/services/shop/orders.ts` |
| Member catalogue, cart check, orders | `src/server/services/shop/member-orders.ts` |
| Alerts | `src/server/services/shop/notify.ts` (preference *Payments & shop*) |
| Web admin | `src/app/g/[gymSlug]/shop/` (Orders and Products tabs) |
| Mobile API | `src/app/api/mobile/v1/member/shop/…`, `…/staff/shop/…`; contract tag **Shop** |
| Member app | `mobile/src/app/(app)/more/shop/` (shop, cart, my orders, order), `mobile/src/lib/cart.ts` |
| Staff app | `mobile/src/app/(app)/more/shop-orders.tsx`, `more/shop-products/` |
| Seed data | `prisma/seed/shop.ts` |

## Tests

- Unit: `tests/unit/shop-domain.test.ts`
- Integration: `shop-rls`, `shop-products`, `shop-orders`, `mobile-shop` (plus the isolation and
  mobile API matrices)
- End to end: `tests/e2e/shop.spec.ts`
- Mobile: `mobile/tests/shop.test.tsx`, `mobile/tests/staff-shop.test.tsx`

## Not in this version

Online payment for shop orders, delivery, stock counts (in stock is a switch), discounts and
coupons, and product variants with different prices.
