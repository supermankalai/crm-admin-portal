import type { Metadata } from "next";
import { headers } from "next/headers";
import { formatMoney } from "@/domain/money";
import { loadPayPage } from "@/server/services/online-pay/webhook";
import { Checkout } from "./checkout";

export const metadata: Metadata = { title: "Pay for your plan", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * The payment page the member app opens in its browser (docs/ONLINE_PAYMENTS.md). Reached only by a
 * signed, 30-minute link for one member's purchase; shows the plan and opens Razorpay Checkout with
 * the gym's Key ID and the order. No sign-in here and no secret ever reaches the page.
 */
export default async function PayPage({ params, searchParams }: { params: Promise<{ purchaseId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { purchaseId } = await params;
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const page = await loadPayPage(purchaseId.slice(0, 64), qs);
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
      {page.kind === "expired" && (
        <section className="grid gap-2">
          <h1 className="text-2xl font-bold">This payment link has expired</h1>
          <p className="text-muted-foreground">Go back to the app and tap Pay again.</p>
        </section>
      )}
      {page.kind === "paid" && (
        <section className="grid gap-2">
          <h1 className="text-2xl font-bold">Paid</h1>
          <p className="text-muted-foreground">
            Your {page.planName} plan starts {page.startDay}. You can go back to the app.
          </p>
        </section>
      )}
      {page.kind === "received" && (
        <section className="grid gap-2">
          <h1 className="text-2xl font-bold">Payment received</h1>
          <p className="text-muted-foreground">We&apos;ll let you know when your {page.planName} plan is active. You can go back to the app.</p>
        </section>
      )}
      {page.kind === "pay" && (
        <>
          <header className="grid gap-1">
            <p className="text-sm font-semibold" style={{ color: page.brandColor }}>
              {page.gymName}
            </p>
            <h1 className="text-2xl font-bold">{page.planName}</h1>
            <p className="text-muted-foreground">Starts {page.startDay}</p>
          </header>
          <p className="text-4xl font-bold tabular-nums">{formatMoney(page.amountMinor, page.currency)}</p>
          {page.testMode && <p className="rounded-md bg-amber-500/15 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">Test mode: no real money is taken</p>}
          <Checkout
            purchaseId={page.purchaseId}
            link={{ g: qs.get("g") ?? "", m: qs.get("m") ?? "", e: qs.get("e") ?? "", s: qs.get("s") ?? "" }}
            keyId={page.keyId}
            orderId={page.orderId}
            amountMinor={page.amountMinor}
            currency={page.currency}
            gymName={page.gymName}
            planName={page.planName}
            memberName={page.memberName}
            color={page.brandColor}
            label={`Pay ${formatMoney(page.amountMinor, page.currency)}`}
            nonce={nonce}
          />
          <p className="text-xs text-muted-foreground">Payments go to {page.gymName} through Razorpay: UPI, cards and netbanking.</p>
        </>
      )}
    </main>
  );
}
