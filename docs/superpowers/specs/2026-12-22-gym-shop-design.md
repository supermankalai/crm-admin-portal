# Gym shop: design (Part 1 of the member app roadmap)

Date: 2026-12-22. Status: draft for approval.

## Why

Gym owners sell supplements, T-shirts, shakers and similar products at the front desk. The shop lets members see those products in the member app, reserve them, and collect and pay at the desk. Owners get a new sales channel and a record of shop sales next to their membership revenue. The shop is also the base for the new member home screen (Part 2), whose cart icon and promotion banner ("Add to cart") need it.

Roadmap agreed with the owner of GymPilot: 1 Gym shop → 2 New member home screen (with announcements, progress, promotion banners) → 3 Online plan payment with each gym's own Razorpay → 4 GymPilot Studio (videos).

Design mockups: the "GymPilot member app" design canvas (screens Gym shop, Cart → order placed, My orders).

## Goals

- Staff add and maintain products (photo, price, category, options such as sizes or flavours, in stock, visible) in the web admin and the staff mobile app.
- Members browse products, keep a cart, place an order for pickup, follow its status and cancel it while it is still waiting.
- Staff see new orders, mark them ready (the member is notified), and mark them collected while recording how the member paid. The sale then appears as a normal invoice and payment, so it shows up in payments, invoices and reports without new reporting code.
- The shop is a feature of the gym's GymPilot plan, switched per platform plan like the other features.

## Non-goals (not in Part 1)

- Online payment for shop orders. Nearly everyone collects at the gym; the owner asked for pay-at-desk only. (Online plan payment is Part 3.)
- Delivery, shipping addresses, coupons, discounts, taxes per product.
- Stock counting. A product is simply in stock or out of stock.
- Selling to non-members or walk-ins through the app; staff can already sell at the desk with an invoice.
- The new member home screen and promotion banners (Part 2).

## Anti-goals (would make it a failure even if it works)

- A member pays a price the server did not set. Prices, names and totals always come from the server, and an order keeps a snapshot of them.
- A member sees or changes another member's orders, or another gym's products. Everything is tenant-scoped with RLS like the rest of the app.
- Shop sales that don't show up in the gym's revenue, or show up twice.
- A busy desk having to click through many steps. Ready and Collected are one tap each (Collected adds one payment-method choice).

## Order statuses

Three steps plus cancelled, as the owner asked:

| Status | Set by | Meaning |
|---|---|---|
| Placed | Member | The gym has the order. The member may still cancel. |
| Ready | Staff | Packed and waiting at the desk. The member gets a push notification and an inbox message. |
| Collected | Staff | Handed over and paid. Staff pick the payment method; an invoice and a payment are recorded. Final. |
| Cancelled | Member (while Placed) or staff (while Placed or Ready) | Nothing to pay. Final. Staff may add a short reason, shown to the member. |

No other transitions. Collected and Cancelled are final; a mistake is fixed with the existing refund flow on the payment.

[My calls, raised by the review:]
- A refunded shop payment leaves the order as Collected; there is no "refunded" status. The refund shows on the payment, as for any other sale.
- An order already Placed or Ready is not blocked when its product later goes out of stock, changes price or is archived. It keeps its own copy of the lines; if the gym can't supply it, staff cancel with a reason.
- Shop data belongs to the gym as a whole, not to a branch or location, like the rest of the gym's tenant data.

## Products

Fields: name (2–80 chars), description (optional, up to 500), category, price, options, photo (optional), in stock (yes/no), visible to members (yes/no), sort order.

- Category: a fixed list (Supplements, Apparel, Accessories, Drinks & snacks, Other). [My call: a fixed list keeps the member filter chips tidy and needs no category management screen. It can become editable later.]
- Options: an optional list of up to 10 choices (each up to 30 chars), e.g. S, M, L, XL or Chocolate, Vanilla. If a product has options, the member must pick one when adding it to the cart, and the order line records it. One price for all options. [My call: per-option prices are rare for gym products and would double the form.]
- Price: in the gym's currency, stored in minor units like invoices. The price the member sees is the price they pay. [My call. How tax appears on the invoice is covered under "Recording the sale".]
- Photo: one picture per product, JPEG/PNG/WebP, resized and stored with the existing storage service. Products without a photo show a coloured tile with the name's first letters (as in the mockup).
- Deleting a product archives it: it disappears from the shop and the product list, but past orders keep their copy of the name and price.
- Members only see products that are visible; out-of-stock products are shown greyed with "Out of stock" and can't be added. [My call: showing them tells members the gym carries it.]

## Placing an order (member)

- The cart lives on the phone (it survives app restarts) until the order is placed. When the cart opens and when the order is placed, the server checks every line: the product still exists, is visible and in stock, and the option is still offered. Lines that fail are shown to the member with the reason, and the order is not placed until they are removed.
- Limits: up to 20 different lines, quantity 1–20 each, a note of up to 300 characters. A member can have at most 5 open orders (Placed or Ready) at a time, and placing orders is rate limited like other member actions.
- Prices and totals are recalculated on the server; the app's numbers are only a preview.
- Placing an order requires an active member account in that gym (same rule as booking a class). [Builder: confirm whether members with an expired membership may still order; my call is yes, since collecting at the desk is a reason to visit.]

## Staff side

Who may do what (new permissions):

| Permission | Owner | Manager | Front desk | Trainer |
|---|---|---|---|---|
| shop.manage: add, edit, hide, archive products | ✓ | ✓ | | |
| shop.orders: see orders, mark ready, mark collected, cancel | ✓ | ✓ | ✓ | |

Marking an order collected also records a payment, so it follows the same rules as recording a payment today (whoever holds shop.orders may do it; the payment's "recorded by" is that staff member).

Web admin (new "Shop" item in the gym sidebar, shown when the plan includes the shop):
- Orders tab (default): status filter with counts (Placed, Ready, Collected, Cancelled), newest first, search by order number or member name. Each order shows the member, items, note, total and placed time, with the actions its status allows. The sidebar item shows the number of Placed orders.
- Products tab: list with photo, name, category, price, in stock and visible switches that save straight away, plus Add product / Edit product with photo upload, and Archive.

Staff mobile app (for owners, managers and front desk):
- "Shop orders" screen: the same list and actions, built for the desk (big buttons, pull to refresh).
- "Products" screen: list with the two switches, add and edit with a photo from the camera or gallery.
- Entry point: in the staff app's existing menu. [Builder: put it where the staff app's other gym tools live.]

When staff mark Collected they choose the method from the payment methods the app already records: cash, card, or transfer (shown as "UPI / bank transfer"), with an optional reference such as the UPI transaction ID. In one database transaction the order becomes Collected, an invoice is created for the member ("Shop order #1024", one line per item, paid in full) and a payment is recorded against it.

## Member side

Until the new home screen (Part 2) adds a Shop tab, the member app gets "Gym shop" and "My orders" entries in its More menu. [My call: a sixth tab is too many, and Part 2 reworks the tabs anyway.] The shop entry only appears when the gym's plan includes the shop and the gym has at least one visible product.

Screens, matching the mockups: Shop (category chips, product grid, add with + / −, option picker when needed), Cart (items, quantities, "collect at the front desk, pay when you collect", note, total, Place order), Order details (status tracker, items, total, Cancel while Placed), My orders (list with status chips).

Notifications to the member: when an order becomes Ready ("Your order #1024 is ready to collect"), and when staff cancel it (with the reason). Both as push and in the app inbox, following the member's notification settings.

## Recording the sale

At Collected, in one transaction: the next invoice number is taken, an invoice is created for the member with the description "Shop order #1024" and a total equal to the order total, and the existing pay-at-sale step records a full payment with the chosen method. The order stores the invoice it produced. Because this reuses the normal payment step, the member also gets the gym's usual payment receipt (for example the WhatsApp payment message, when the gym has switched it on).

Tax: the order total is the amount paid. If the gym has a tax rate set, the invoice shows the tax contained in that amount rather than adding tax on top. [My call, so the member never pays more at the desk than the app showed. Builder: check how the existing invoice code applies the gym tax rate and keep this rule.]

## Numbers

Orders get a per-gym running number (1001, 1002, …) shown to members and staff, separate from invoice numbers. [My call: starting at 1001 looks less empty to the first customers.]

## Plan feature

A new platform plan flag, "Gym shop", off by default for existing plans. The super admin switches it on per plan. With the flag off, the shop is hidden everywhere and its pages, actions and API endpoints refuse with the existing "not included in your plan" message. Products and orders already created stay in the database untouched if a gym moves to a plan without the shop.

## Approaches considered

1. **Orders recorded as invoices and payments at collection (chosen).** Shop sales reuse the existing invoice, payment, refund and report code. Small extra work at the Collected step; no new money reporting.
2. Shop orders with their own payment records and their own sales report. More independent, but duplicates reporting and refunds, and shop money would be missing from the gym's revenue totals.
3. Create the invoice when the order is placed (unpaid) and mark it paid at collection. Shows reserved orders as unpaid invoices and inflates "outstanding" amounts with orders that may be cancelled. Rejected.

## Where it lives in the code

Follow the existing patterns; nothing here needs new infrastructure.

- Data: new tenant tables for products, orders and order lines, each with the standard RLS block from the marketing migration (tenant read, insert, update, delete, gym-id immutable trigger), plus member policies so a member reads visible products and only their own orders, and places and cancels orders through the member-action path used by class booking. Grants go in `prisma/sql/002_grants.sql`. The isolation matrix test picks the new tables up automatically.
- Order numbers: a per-gym counter, the same mechanism as invoice numbers (`gymCounter`), with its own key.
- Plan flag: a `featureShop` column on `PlatformPlan`, wired through the same places as `featureMarketing` (shared feature keys and labels, tenant resolve, plan limits defaults, platform plan form and validation, test fixtures). The member app learns it through the current-gym response, like `liveSessions`.
- Permissions: `shop.manage` and `shop.orders` in the shared permission list, with the role table above.
- Photos: a new file kind for product photos, stored with the existing storage service and image checks (JPEG/PNG/WebP, 2 MB). Members may read product photos through the signed mobile file URLs, which today allow only the gym logo, so that check and its RLS policy are extended to product photos.
- Sale: invoice number, invoice create and the pay-at-sale helper from the billing services, as membership and PT package sales do. The order links to its invoice.
- Notifications: two new notification types (order ready, order cancelled by the gym), registered everywhere notification types are listed, delivered through the in-app channel and the push job, with a member preference.
- Web: a "Shop" item in the gym nav (permission and feature gated) with Orders and Products pages modelled on the membership plans pages and server actions.
- Mobile: member endpoints and staff endpoints in the shared API contract, served by the mobile route helper; member screens reached from More; staff screens reached from the staff menu.
- Tests: unit tests for cart and order rules, integration tests for services, RLS and mobile routes (using the two-gym fixtures), a web e2e test for products and orders, and mobile jest tests for the shop and cart screens.

## Left to the builder

- Exact screen layouts beyond the mockups, empty states and loading states.
- Image resize sizes and storage paths, following the existing storage service.
- How the staff "new order" count refreshes (poll on focus is fine).
- Test split across unit, integration and e2e, following the repo's existing layout.
