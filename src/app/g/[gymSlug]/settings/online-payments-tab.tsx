import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { SWITCH_PROBLEM_TEXT } from "@/domain/online-pay";
import type { getOnlinePaySettings } from "@/server/services/online-pay/settings";
import { CopyField, DisconnectRazorpay, OnlinePaySwitch, RazorpayKeysForm, ReplaceKeys } from "./online-payments-forms";

type Settings = Awaited<ReturnType<typeof getOnlinePaySettings>>;

/** Settings → Online payments (owners): connect the gym's own Razorpay account and switch it on. */
export function OnlinePaymentsTab({ gymSlug, readOnly, s, formatTime }: { gymSlug: string; readOnly: boolean; s: Settings; formatTime: (d: Date) => string }) {
  if (!s.featureOn) {
    return (
      <Panel
        title="Online payments"
        description="Let members renew their plan in the app and pay with UPI, cards or netbanking through your own Razorpay account. Your GymPilot plan doesn't include online payments yet: upgrade in Plan & billing."
        className="animate-rise-in"
      >
        <p className="text-sm text-muted-foreground">Nothing to set up until your plan includes it.</p>
      </Panel>
    );
  }
  return (
    <>
      <Panel
        title="Online payments"
        description="Members renew their plan in the app and pay into your own Razorpay account. Razorpay's fees are charged to your account, and Razorpay settles payments to your bank. GymPilot never holds the money."
        className="animate-rise-in"
      >
        <div className="grid gap-4">
          {!s.currencyOk && <p className="text-sm text-bad-text">{SWITCH_PROBLEM_TEXT.currency}</p>}
          <OnlinePaySwitch gymSlug={gymSlug} enabled={s.enabled} problem={s.problem ? SWITCH_PROBLEM_TEXT[s.problem] : null} readOnly={readOnly} />
          <p className="text-sm text-muted-foreground">
            Members can buy the plans ticked &quot;Sell online&quot; in Membership plans ({s.sellablePlans} {s.sellablePlans === 1 ? "plan" : "plans"} now).
          </p>
        </div>
      </Panel>

      <Panel
        title="Razorpay account"
        description={s.connected ? "Connected. The Key Secret is stored encrypted and never shown again." : "Paste the keys from your Razorpay dashboard. GymPilot checks them with Razorpay before saving."}
        action={s.connected && (s.testMode ? <StatusDot tone="warn">Test mode</StatusDot> : <StatusDot tone="good">Live</StatusDot>)}
        className="animate-rise-in"
      >
        {s.connected ? (
          <div className="grid gap-4">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Key ID</dt>
                <dd className="font-mono break-all">{s.keyId}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Key Secret</dt>
                <dd className="font-mono">••••{s.secretLast4 ?? ""}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Mode</dt>
                <dd>{s.testMode ? "Test" : "Live"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Last webhook</dt>
                <dd className={s.lastWebhookAt ? undefined : "text-muted-foreground"}>{s.lastWebhookAt ? formatTime(s.lastWebhookAt) : "None yet"}</dd>
              </div>
            </dl>
            {s.testMode && <p className="text-sm text-muted-foreground">Test mode: no real money is taken. Memberships members buy are marked Test so you can delete them. Replace with live keys before telling members.</p>}
            {!s.lastWebhookAt && (
              <p className="rounded-[14px] border border-warn/40 bg-warn/5 px-4 py-3 text-sm text-warn-text">
                We haven&apos;t received a webhook from Razorpay yet. Add it (step 2) so payments are confirmed even if a member closes the app.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <ReplaceKeys gymSlug={gymSlug} readOnly={readOnly} />
              <DisconnectRazorpay gymSlug={gymSlug} readOnly={readOnly} />
            </div>
          </div>
        ) : (
          <RazorpayKeysForm gymSlug={gymSlug} readOnly={readOnly || !s.currencyOk} />
        )}
      </Panel>

      <Panel title="How to set it up" className="animate-rise-in">
        <div className="grid gap-4 text-sm">
          <ol className="grid gap-3">
            {[
              <>In the Razorpay Dashboard, open Account &amp; Settings, then API keys, and generate a key. Copy the Key ID and Key Secret into the form above.</>,
              <>
                Open Webhooks, then Add new webhook. Paste the address below, type a webhook secret (and paste the same secret above), and tick the events <span className="font-mono">payment.captured</span>,{" "}
                <span className="font-mono">order.paid</span> and <span className="font-mono">payment.failed</span>.
              </>,
              <>Tick &quot;Sell online&quot; on the plans members may buy in the app, then switch on &quot;Members can pay online&quot;.</>,
            ].map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums" aria-hidden>
                  {i + 1}
                </span>
                <span className="min-w-0 pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <CopyField label="Webhook address" value={s.webhookUrl} />
          <p className="text-muted-foreground">Refunds are made in your Razorpay dashboard; record them in GymPilot on the invoice as you do today.</p>
        </div>
      </Panel>
    </>
  );
}
