# Online plan payments (gym's own Razorpay): design

Roadmap part 3 of the member app (1 Gym shop, done; 2 Home screen, done; **3 Online plan
payments**; 4 GymPilot Studio). Branch to be created from `main` at f08aba4.

## Intent

Members renew or buy a membership plan **in the app** and pay online, so they don't have to queue
at the desk. The money goes **straight into the gym's own Razorpay account**; GymPilot never holds
it. Owners choose whether online payment is on and **which plans can be bought online** (typically
the longer ones: 6 months, a year). It also prepares Studio (part 4), which unlocks with longer
plans, so "Renew plan" becomes the way members move up to them.

Success: a member taps *Renew plan* on Home, picks the 6-month plan, pays with UPI, and within
seconds sees "Paid. Your 6 Months plan starts 15 Jan", with the membership, invoice and payment
already in the gym's records, as if the desk had sold it.

## Goals

- Owner connects the gym's Razorpay account by pasting its keys; GymPilot checks them first.
- One gym switch **"Members can pay online"** plus a **"Sell online"** tick on each membership plan.
- Members buy any ticked plan from the app; the purchase creates membership + invoice + payment in
  one transaction, exactly once, even if the member closes the app mid-payment.
- Staff see online payments in Payments with method **Online (Razorpay)** and the Razorpay id.
- Works on Android and iPhone (a gym membership is a real-world service: Apple and Google allow an
  outside payment provider for it).

## Non-goals

- Refunds from GymPilot. The gym refunds in its Razorpay dashboard and records the refund in
  GymPilot with the existing refund action.
- Prorated upgrades or changing a running plan. A purchase always starts after the current one.
- Auto-renew / recurring payments.
- Online payment for shop orders (stays pay-at-desk), PT packages or invoices raised at the desk.
- "Connect with Razorpay" (OAuth). Needs AATRALX to be a Razorpay Technology Partner; can be added
  later on top of the keys.
- Money passing through AATRALX (Razorpay Route).

## Anti-goals (a failure even if it works)

- A member is charged and gets no membership, or gets two memberships for one payment.
- A member pays a different price than the one shown when they tapped Pay.
- Razorpay secrets readable by anyone but the server (not in logs, audit rows, API responses,
  the web page after saving, or git).
- One gym's keys or webhook able to create payments or memberships in another gym.

## Constraints

- Next.js 16 (read `node_modules/next/dist/docs/` before pages/routes), Prisma 7, Postgres FORCE
  RLS, `gymAction` for web actions, `mobileRoute` + shared contract schemas for the API, ISO date
  strings, migrations via `npm run db:migrate` (new enum values in their own migration, used only
  after), never db:seed on dev/prod. Isolation matrix and mobile API matrix must cover new
  tables/endpoints.
- Secrets encrypted at rest with the existing `src/server/crypto` helpers (as the Meta/WhatsApp
  tokens are). Only the owner sees or changes them; the page shows the key id and the last 4
  characters of the secret only.
- Gym-local dates (gym timezone) for start dates, as everywhere else.
- Accessibility: 44 pt targets, labels on icon buttons (app); labelled fields (web).

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Owner pastes Razorpay Key ID, Key Secret and webhook secret into GymPilot | One-time copy of three values (with on-page steps); we store secrets encrypted | **Chosen** (user) |
| B | "Connect with Razorpay" OAuth button | Smoothest, but needs AATRALX approved as a Razorpay Technology Partner (weeks, not in our hands) | Later, on top of A |
| C | All payments into AATRALX's Razorpay, split to gyms (Route) | Money passes through AATRALX: refunds, disputes and regulatory duties for every gym; contradicts "gym's own Razorpay" | Dropped |

Toggle scope: **gym switch + "Sell online" per plan** (user), over a single gym-wide switch, so
owners can put only longer plans online.

Payment screen (my call): Razorpay **Standard Checkout** (checkout.js) on a GymPilot page opened
in the app's in-app browser, rather than Razorpay's native SDK, which needs a native module that
doesn't fit the Expo setup cleanly. UPI apps, cards and netbanking all work from the page.

## What gets built

### Plan feature and permissions

- New GymPilot plan feature **"Online payments"** (`PlatformPlan.featureOnlinePayments`, ticked by
  the super admin in /admin/plans, like *Gym shop*). Off: the settings page shows an upgrade note,
  the member API returns "not available", the app shows the desk sheet.
- Keys and the gym switch: **owner only** (new permission `payments.online.manage`, OWNER only).
- "Sell online" tick on a plan: whoever can edit plans today (`plans.manage`).

### Web: Settings → Online payments (owner)

- Fields: **Key ID**, **Key Secret**, **Webhook secret**. On save, GymPilot calls Razorpay with the
  keys (a harmless read, e.g. fetch orders with count 1) and refuses keys that fail, with Razorpay's
  reason in plain words. Test keys (`rzp_test_…`) are allowed and labelled **Test mode** everywhere
  staff see payments, so owners can try it first.
- After saving, the page shows: key id, "secret ending ••••1a2b", test/live badge, **Replace keys**
  and **Disconnect** (disconnect also switches online payment off).
- The **webhook address** to paste in Razorpay (Dashboard → Webhooks), with the events to tick
  (`payment.captured`, `order.paid`), and a "last webhook received" time so owners can see it works.
- Switch **Members can pay online**: can only be turned on when keys are saved and at least one
  plan is ticked; otherwise it explains what's missing.
- Short step-by-step help: where to find the keys in Razorpay, that Razorpay's fees are charged to
  the gym, and that payments are settled to the gym's bank by Razorpay.

### Web: Membership plans

- Plan form gets **Sell online** (checkbox, default off). Plans list shows an "Online" badge.
- Only active, not-deleted plans can be sold; trial plans (`type TRIAL`) can't be ticked.

### Web: Payments

- Method **Online (Razorpay)** (new `PaymentMethod.ONLINE`), reference = Razorpay payment id,
  "Recorded by: Member (online)". Filter by method includes it. Test-mode payments carry a
  **Test** badge.

### Member app

- **Renew plan** (Home) and **My membership → Renew**: when the gym's switch is on, the plan
  feature is on, the gym is writable and at least one plan is ticked, the sheet lists the ticked
  plans, the member's current plan first, each with total price including the gym's tax and its
  start date. Otherwise the sheet stays as today (phone and address).
- Start date: the day after the member's current (active or frozen) membership ends, or today when
  there is none: the same rule as the desk's suggested start (`renewalStartDate`).
- **Pay ₹X** creates the purchase on the server and opens the payment page in the in-app browser
  (`expo-web-browser`). When the browser closes, the app asks the server for the purchase status
  and shows **"Paid. Your <plan> starts <date>"**, "Payment not finished" (with Try again), or
  "Checking your payment…" while the server waits for Razorpay. Membership, card and Home refresh.
- "Pay at the desk instead" link keeps the old sheet one tap away.

### Payment page (web, public URL, opened by the app)

- `/pay/<purchaseId>?t=<token>`: a short-lived signed link tied to the purchase and member (no
  login cookie in the in-app browser). Shows gym name, plan, start date, amount, and opens Razorpay
  Checkout with the gym's **Key ID** and the Razorpay **order id** (never the secret).
- On success, Razorpay's handler posts `razorpay_order_id`, `razorpay_payment_id`,
  `razorpay_signature` to the server, which verifies the signature with the gym's Key Secret and
  completes the purchase, then shows "Paid, return to the app" and deep-links back
  (`fitcrm://…`), with a plain button as fallback.

### Server: purchase lifecycle

New table **`OnlinePlanPurchase`** (tenant table, RLS): gym, member, plan, price snapshot
(`subtotalMinor`, `taxMinor`, `totalMinor`, `currency`), `startDate`, Razorpay `orderId`
(unique per gym), `paymentId`, `status` (`CREATED`, `PAID`, `FAILED`, `EXPIRED`), `testMode`,
resulting `membershipId`/`invoiceId`/`paymentRecordId`, `createdAt`, `paidAt`, `failureReason`.

1. **Create** (member API): checks feature, switch, writable gym, plan ticked and active; computes
   price with `priceMembershipSale` and the start date; checks the plan's member limit; if the
   member already has a `CREATED` purchase younger than 30 minutes for the same plan and price,
   returns that one (so double taps don't make two orders; a different plan makes a new purchase,
   see 7 below); otherwise creates a Razorpay Order with the gym's keys (amount = total, our
   purchase id as `receipt`, notes: gym id, member id, plan id); saves the row; returns purchase id
   + signed page link.
2. **Complete** (from the page's signed reply **or** the webhook, whichever first): verify
   signature (page: `order_id|payment_id` HMAC with key secret; webhook: body HMAC with webhook
   secret); check amount and currency equal the snapshot and the order id belongs to this gym; if
   the payment is only `authorized`, capture it via the API. Then, **in one transaction, locking the
   purchase row**: if already `PAID`, do nothing; otherwise create membership + invoice + payment
   (method ONLINE, reference = payment id), exactly as a desk sale with "paid in full" does,
   including tax, invoice numbering, trial ending, marketing tracking, the payment receipt
   notification and audit rows; mark the purchase `PAID`.
   - If the start date now overlaps (e.g. the desk sold a plan meanwhile), start the new
     membership the day after the latest one instead of failing: the member has paid.
3. **Expire**: a job marks `CREATED` purchases older than 24 h `EXPIRED` (Razorpay orders aren't
   charged unless paid). A payment arriving for an expired purchase still completes it (money
   received wins), and staff get an alert.
4. **Failures**: `payment.failed` webhooks record the reason on the purchase (member sees "Payment
   not finished"). If completion throws after a captured payment, the purchase stays `CREATED` with
   the error saved, staff get an alert "Online payment received but not applied", and the webhook
   retry or a manual "Apply now" button on the purchase retries.

Webhook endpoint: `POST /api/razorpay/webhook/<gymId>`. The gym id only selects which webhook
secret to verify with; an unsigned or wrongly signed body is rejected (401) and never parsed
further. Events for orders not found in that gym are ignored with 200.

Who writes what: members can't insert memberships, invoices or payments under RLS, and the webhook
has no user. Completion therefore runs with the same trusted path the server already uses for
unattended work (owner-role client or a SECURITY DEFINER function); the builder picks the one that
matches existing patterns (`src/server/db/owner.ts`, the Meta/WhatsApp webhook processing) and keeps
every write scoped to the purchase's gym. `Payment.recordedById` becomes nullable, allowed null only
for method ONLINE (CHECK constraint).

### Notifications

- Member: the existing payment receipt notification (push + inbox).
- Staff: "Priya Raman renewed online: 6 Months, ₹9,000" in the staff inbox; plus the alerts in
  steps 3 and 4.

## Decided by the user

- Each gym's own Razorpay account; money never passes through AATRALX.
- Gym switch **plus** "Sell online" per plan.
- Connect by **pasting keys** (Key ID, Key Secret, webhook secret).
- Flow, safety rules and out-of-scope list as played back on 2026-12-23 ("ok fine").

## My calls (open to change)

- Online payments is a GymPilot plan feature (super admin ticks it), like the shop.
- Keys and switch: owner only; "Sell online": plan editors.
- Test keys allowed and clearly marked Test.
- Standard Checkout in an in-app browser rather than the native SDK.
- An open purchase is reused for 30 min for the same plan and price (see 7 below), 24 h expiry, payment after expiry still honoured.
- A plan paid online after the desk sold an overlapping one starts after it rather than failing.
- Trial plans can't be sold online.

### Settled after the builder check (my calls)

1. **Keys replaced or disconnected with orders still open.** Each purchase stores the Razorpay
   key id it was created with. Replacing keys keeps the previous key set (encrypted) until every
   purchase made with it is settled or 24 h old, and signatures are checked with the purchase's own
   key set. Disconnect stops new purchases at once, and the old keys are kept the same way.
   Payments already taken are never lost to a key change.
2. **Webhook not set up, or app closed mid-payment.** The server does not depend on either reply
   alone. When the app asks for a purchase's status, when the expiry job runs, and when staff press
   **Check now**, the server asks Razorpay for the order's payments with the purchase's keys and
   completes the purchase if one is captured or authorized. The webhook is strongly recommended,
   with a warning on the settings page until the first one arrives, but not required.
3. **Who can buy, and changes between Pay and completion.** Any member who can sign in to the
   app, prospects (trial visitors) included. The plan-limit check runs at Create, before any money
   is taken. At completion money received always wins: the price snapshot is used even if the plan
   was changed, turned off or unticked, or the gym became read-only. A frozen member's new plan
   starts after the current one, the same rule as overlap. If the member was archived or deleted,
   or completion fails for any other reason, the purchase goes to "received but not applied" (alert
   plus **Apply now**).
4. **Currency and amounts.** Online payment is for INR gyms only; the settings page explains this
   if the gym uses another currency. A plan whose total is under ₹1 can't be ticked "Sell online".
5. **Where staff see purchases.** A new **Online purchases** tab on the Payments page lists purchases
   that are open, failed, expired or received but not applied, with **Check now** and **Apply now**.
   It needs `payments.record`, like recording a payment at the desk. Staff alerts link there.
6. **Expiry and alerts.** Expiry is a job in the existing job runner (`scripts/jobs-run.ts`), and
   staff alerts go in the existing staff notifications inbox.
7. **Changing plans after tapping Pay.** Reuse an open purchase only for the same plan and the same
   price. Choosing a different plan creates a new purchase. If the member somehow pays both, both
   are applied (the second starts after the first) and staff get an alert, so the gym can refund one
   in Razorpay.
8. **Test keys on a live gym.** Allowed, as the way for the owner to try it. While test keys are
   saved, the settings page and the member's renew sheet both say **Test mode: no real money is
   taken**, and every membership, invoice and payment it creates carries a Test badge, so staff can
   delete them. The owner is trusted to switch to live keys before telling members.
9. **Member leaves for a UPI app and never comes back.** The app checks for about 20 s (which also
   asks Razorpay, per 2), then says "We'll let you know when it's confirmed". The member's payment
   receipt notification arrives when the purchase completes, and the membership screen refreshes
   whenever the app is opened.

Note for planning: `Payment.recordedById` is required today, and `sellMembership` requires a
staff context. Completion needs a version of the sale that runs without staff (a shared core
pulled out of `sellMembership`/`payAtSale`), not a straight reuse.

## Left to the builder

- Exact Razorpay API calls and the HTTP client (no SDK needed; plain `fetch` with Basic auth is
  enough), timeouts and error mapping.
- The trusted write path for completion (see above), the signed page-link format and TTL (suggest
  30 min, same signing helpers as the file links).
- Deep link back to the app (existing scheme), and how the app polls status after the browser
  closes (suggest up to 20 s, then "We'll let you know when it's confirmed").
- Seed data (a test-mode setup on one seeded gym, never real keys), docs page
  `docs/ONLINE_PAYMENTS.md`, README section.
