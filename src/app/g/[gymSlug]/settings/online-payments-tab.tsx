import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SWITCH_PROBLEM_TEXT } from "@/domain/online-pay";
import type { getOnlinePaySettings } from "@/server/services/online-pay/settings";
import { CopyField, DisconnectRazorpay, OnlinePaySwitch, RazorpayKeysForm, ReplaceKeys } from "./online-payments-forms";

type Settings = Awaited<ReturnType<typeof getOnlinePaySettings>>;

/** Settings → Online payments (owners): connect the gym's own Razorpay account and switch it on. */
export function OnlinePaymentsTab({ gymSlug, readOnly, s, formatTime }: { gymSlug: string; readOnly: boolean; s: Settings; formatTime: (d: Date) => string }) {
  if (!s.featureOn) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Online payments</CardTitle>
          <CardDescription>Let members renew their plan in the app and pay with UPI, cards or netbanking through your own Razorpay account. Your GymPilot plan doesn&apos;t include online payments yet: upgrade in Plan &amp; billing.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Online payments</CardTitle>
          <CardDescription>
            Members renew their plan in the app and pay into your own Razorpay account. Razorpay&apos;s fees are charged to your account, and Razorpay settles payments to your bank. GymPilot never holds the money.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {!s.currencyOk && <p className="text-sm text-destructive">{SWITCH_PROBLEM_TEXT.currency}</p>}
          <OnlinePaySwitch gymSlug={gymSlug} enabled={s.enabled} problem={s.problem ? SWITCH_PROBLEM_TEXT[s.problem] : null} readOnly={readOnly} />
          <p className="text-sm text-muted-foreground">
            Members can buy the plans ticked &quot;Sell online&quot; in Membership plans ({s.sellablePlans} {s.sellablePlans === 1 ? "plan" : "plans"} now).
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Razorpay account</CardTitle>
          <CardDescription>{s.connected ? "Connected. The Key Secret is stored encrypted and never shown again." : "Paste the keys from your Razorpay dashboard. GymPilot checks them with Razorpay before saving."}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {s.connected ? (
            <>
              <dl className="grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">Key ID</dt>
                <dd className="font-mono">{s.keyId}</dd>
                <dt className="text-muted-foreground">Key Secret</dt>
                <dd className="font-mono">••••{s.secretLast4 ?? ""}</dd>
                <dt className="text-muted-foreground">Mode</dt>
                <dd>{s.testMode ? <Badge variant="warning">Test</Badge> : <Badge variant="success">Live</Badge>}</dd>
                <dt className="text-muted-foreground">Last webhook</dt>
                <dd>{s.lastWebhookAt ? formatTime(s.lastWebhookAt) : "None yet"}</dd>
              </dl>
              {s.testMode && <p className="text-sm text-muted-foreground">Test mode: no real money is taken. Memberships members buy are marked Test so you can delete them. Replace with live keys before telling members.</p>}
              {!s.lastWebhookAt && <p className="text-sm text-amber-700 dark:text-amber-400">We haven&apos;t received a webhook from Razorpay yet. Add it (step 2) so payments are confirmed even if a member closes the app.</p>}
              <div className="flex flex-wrap gap-2">
                <ReplaceKeys gymSlug={gymSlug} readOnly={readOnly} />
                <DisconnectRazorpay gymSlug={gymSlug} readOnly={readOnly} />
              </div>
            </>
          ) : (
            <RazorpayKeysForm gymSlug={gymSlug} readOnly={readOnly || !s.currencyOk} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How to set it up</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <ol className="grid list-decimal gap-3 pl-5">
            <li>In the Razorpay Dashboard, open Account &amp; Settings → API keys and generate a key. Copy the Key ID and Key Secret into the form above.</li>
            <li>
              Open Webhooks → Add new webhook. Paste the address below, type a webhook secret (and paste the same secret above), and tick the events <span className="font-mono">payment.captured</span>, <span className="font-mono">order.paid</span> and{" "}
              <span className="font-mono">payment.failed</span>.
            </li>
            <li>Tick &quot;Sell online&quot; on the plans members may buy in the app, then switch on &quot;Members can pay online&quot;.</li>
          </ol>
          <CopyField label="Webhook address" value={s.webhookUrl} />
          <p className="text-muted-foreground">Refunds are made in your Razorpay dashboard; record them in GymPilot on the invoice as you do today.</p>
        </CardContent>
      </Card>
    </>
  );
}
