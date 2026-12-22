# Online plan payments

Members buy or renew a membership plan in the app and pay with UPI, cards or netbanking on a
Razorpay page. The money goes **straight into the gym's own Razorpay account**: GymPilot never holds
it and has no Razorpay account of its own. When the payment is confirmed, the server records the
membership, the invoice and the payment in one transaction, exactly once.

Server code is in `src/server/services/online-pay/` and the Razorpay client is in `src/server/razorpay/`.
Shared rules are in `packages/shared/src/domain/online-pay.ts` and validation is in
`packages/shared/src/validation/online-pay.ts`. Design:
[superpowers/specs/2026-12-23-online-plan-payments-design.md](superpowers/specs/2026-12-23-online-plan-payments-design.md).

## Who can do what

| | Owner | Manager | Front desk | Trainer | Member |
|---|---|---|---|---|---|
| Connect Razorpay, replace keys, switch online payments on and off (`payments.online.manage`) | ✓ | | | | |
| Tick "Sell online" on a plan (`plans.manage`) | ✓ | ✓ | | | |
| See Payments → Online purchases, *Check now*, *Apply now* (`payments.record`) | ✓ | ✓ | ✓ | | |
| Pick a plan and pay in the app | | | | | ✓ |

Online payments need the plan flag **Online payments** (`PlatformPlan.featureOnlinePayments`). The
seed turns it on for Growth and Pro. Online payments are for **INR gyms only**. Members see the
online option only when all of these are true:
- the flag is on;
- Razorpay is connected;
- the switch is on;
- the gym is not read-only;
- at least one plan is ticked "Sell online".

## Owner setup (Settings → Online payments)

1. **API keys.** In the Razorpay Dashboard, open *Account & Settings → API keys* and generate a key.
   Paste the **Key ID** and **Key Secret** into the form. GymPilot checks the keys with Razorpay
   before saving them. The secrets are stored encrypted for each gym and are never shown again;
   only the last 4 characters of the Key Secret are displayed.
2. **Webhook.** In Razorpay, open *Webhooks → Add new webhook*.
   - Paste the **Webhook address** shown on the page: `https://<APP_URL>/api/razorpay/webhook/<gymId>`.
   - Type a webhook secret, and paste the same secret into GymPilot.
   - Tick `payment.captured`, `order.paid` and `payment.failed`.

   The page shows when the last webhook arrived. Until one arrives, it warns that the webhook may
   not be set up.
3. **Plans.** In *Membership plans*, tick **Sell online** on each plan members may buy. Each ticked
   plan gets an *Online* badge. A plan can't be ticked if it:
   - is a free trial;
   - is not on sale;
   - totals under ₹1;
   - belongs to a gym that doesn't use INR.
4. **Switch on** *Members can pay online*.

**Replacing keys.** New keys are checked and saved. If orders made with the old keys may still be
paid, the old keys are kept aside until 24 hours after the newest such order, so those payments are
still confirmed. The jobs worker then clears them. **Disconnecting** stops new payments at once and
follows the same rule for keys still in use.

## Test mode

Test keys (`rzp_test_…`) are allowed, so the owner can try the whole flow. While they are saved:
- the settings page and the member's renew sheet say **Test mode: no real money is taken**;
- every membership, invoice and payment created gets a **Test** badge (in Payments, on the
  invoice and in the member's memberships), so staff can find and delete them.

Switch to live keys (`rzp_live_…`) before telling members.

## What the member sees

*Home → Renew plan*, or *Membership → Renew plan / Join a plan*, opens the renew sheet:
1. It lists the plans the gym sells online. The member's current plan comes first. Each row shows
   the total with tax and the start day: the day after the current plan ends, or today.
2. **Pay ₹X** opens the gym's payment page (`/pay/<purchaseId>`) in the browser. The link is signed
   and lasts 30 minutes.
3. The page shows Razorpay Checkout with the gym's Key ID. When the member pays, the page sends
   Razorpay's signed reply to the server. The server applies the payment, then the page returns to
   the app (`fitcrm://pay-return`).
4. The app checks the purchase every 2 seconds for up to 20 seconds. The result is one of:
   - "Paid. Your 6 Months plan starts 15 Jan";
   - "Payment not finished" (with *Try again*);
   - "We'll let you know when it's confirmed".

   A push notification and an in-app notification arrive when the payment is recorded.

*Pay at the desk instead* shows the gym's phone and address, as before. If the member taps Pay again
within 30 minutes for the same plan and price, the open purchase is reused.

## How a payment is confirmed (exactly once)

A purchase (`OnlinePlanPurchase`) is created with a Razorpay order (auto-capture on). Its plan name,
price, tax and start day are copied into the purchase at that moment. Any of these confirms it:

| Path | Verified by |
|---|---|
| The payment page posts Razorpay's reply | Checkout signature: HMAC-SHA256 of `order_id\|payment_id`, keyed with the Key Secret the order was made with |
| Razorpay's webhook (`payment.captured`, `order.paid`, `payment.authorized` → captured first) | `X-Razorpay-Signature` header: HMAC of the raw body, keyed with the webhook secret (old secret too, while it's kept) |
| The member's app asking for the status, staff *Check now*, or the jobs worker | Fetched from Razorpay's API with the gym's keys |

Completion locks the purchase row (`FOR UPDATE`), so concurrent confirmations apply it once. Then it:
- checks the amount and currency;
- records the membership (starting on the copied start day or today, whichever is later, and after
  any plan already booked), the invoice and the payment (method *Online (Razorpay)*, recorded by
  *Member (online)*);
- marks the purchase PAID and notifies the member.

**Money received always wins.** If the payment can't be applied (for example, the plan was archived
in the meantime), the purchase stays open with the reason in `applyError`, and owners, managers and
front desk get an alert. The member is never told it failed.

## What staff see (Payments → Online purchases)

- **Open:** waiting for payment.
- **Needs attention:** received but not applied, failed, or expired.
- **All:** every purchase.

Each row shows the member, the plan, the total, the status with its reason, and a Test badge where
it applies. **Check now** asks Razorpay again. **Apply now** (on rows that were received but not
applied) retries after you've fixed the cause. Paid purchases link to their invoice. The Payments
tab can be filtered by the *Online (Razorpay)* method.

## Jobs worker

`npm run jobs:run` (every minute) runs `runOnlinePayJobs`. For each gym with settings, it:
- asks Razorpay about purchases that have been open for 10 minutes to 24 hours, and applies any
  money received;
- expires purchases open for more than 24 hours, after one last check. Purchases whose money was
  received are never expired, and neither are purchases whose check failed;
- clears old keys after their retire time, once no open purchase uses them;
- deletes a disconnected gym's settings once nothing needs its old keys.

It logs counts only.

## Refunds

Refunds are made in the **Razorpay Dashboard**. Then record them in GymPilot on the invoice, as for
any other payment (Refund on the payment, optionally cancelling the membership).

## Troubleshooting

| Symptom | Check |
|---|---|
| Members don't see online payment | Plan flag on? INR? Connected? Switch on? At least one plan ticked "Sell online"? Gym not read-only? |
| "Last webhook: None yet" | The webhook address and secret in Razorpay match the page, and the three events are ticked. Payments are still confirmed by the app and the jobs worker without it, only later. |
| Razorpay shows the webhook failing with 401 `invalid_signature` | The secret in Razorpay differs from the one saved in GymPilot. Paste it again (Replace keys). |
| A purchase shows "Received, not applied" | Read the reason, fix it (for example un-archive the plan), then *Apply now*. Or refund it in Razorpay. |
| Member paid twice | Both payments are applied, and the second plan starts after the first. Refund one in Razorpay, then record the refund on its invoice. |
| Payment page says the link expired | The link lasts 30 minutes. The member taps Pay again in the app (the open purchase is reused). |

## Security notes

- Key and webhook secrets are encrypted for each gym (`secretCrypto`). They never reach the browser
  or the app; the payment page gets only the Key ID and the order ID.
- The payment page is reached only through the signed link and is not indexed.
- The webhook route takes a body of at most 256 KB and checks the signature before reading anything.
- The confirm route is rate-limited by IP.
- Purchase work runs as the gym's owner (`onlinePayContext`), scoped to that one gym, only after the
  caller is verified.
- The Content Security Policy allows Razorpay's script, frames and API on `/pay/*` only.
