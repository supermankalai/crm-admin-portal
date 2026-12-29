import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CheckCircle2, Circle, MessageCircle } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { formatDateTime } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { WA_KIND_LABEL } from "@/domain/whatsapp";
import { gymBase } from "@/lib/gym-url";
import { publicUrl } from "@/server/http/public-url";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { whatsappTab } from "@/server/services/whatsapp/history";
import { usageView } from "@/server/services/whatsapp/usage";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { cn } from "@/lib/utils";
import { NotInPlan, WhatsAppBanner } from "../marketing-shared";
import { BulkConsentButton, DisconnectWhatsAppButton, MessageCard, RefreshUsageButton } from "./whatsapp-client";

export const metadata: Metadata = { title: "WhatsApp" };

const QUALITY: Record<string, string> = { GREEN: "High", YELLOW: "Medium", RED: "Low" };

const GROUPS = [
  {
    group: "LEADS",
    title: "Enquiries and trials",
    intro: "Sent by themselves to people who enquire or book a free trial, if they agreed to WhatsApp messages. A reply, a booked trial or a call saved as “Talked” stops the reminders.",
  },
  { group: "MEMBERS", title: "Members", intro: "Sent to members who agreed to WhatsApp messages." },
] as const;

function ConnectionDot({ status }: { status: string }) {
  if (status === "CONNECTED") return <StatusDot tone="good">Connected</StatusDot>;
  if (status === "PAYMENT_NEEDED") return <StatusDot tone="warn">Payment needed</StatusDot>;
  if (status === "NEEDS_RECONNECT") return <StatusDot tone="bad">Needs reconnecting</StatusDot>;
  return <StatusDot tone="neutral">Disconnected</StatusDot>;
}

function Step({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      {done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" aria-label="To do" />}
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

export default async function WhatsAppPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="marketing" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const month = (await searchParams).month === "last" ? "last" : "this";
  const [tab, usage] = await Promise.all([whatsappTab(ctx), usageView(ctx, month)]);
  const { status: s, templates, canManage } = tab;
  const c = s.connection;
  const live = c && c.status !== "DISCONNECTED";
  const tz = ctx.gym.timezone;
  const connectHref = publicUrl(`/meta/whatsapp?gym=${encodeURIComponent(slug)}`).toString();
  const notAgreed = s.setup.members - s.setup.consentedMembers;
  const base = `${gymBase(slug)}/marketing/whatsapp`;
  // GymPilot can't see whether a card is on file; the step counts as done once a message was actually sent.
  const anySent = usage.byKind.some((k) => k.sent > 0);

  return (
    <>
      <PageHeader
        title="WhatsApp"
        description="Automatic messages from your own WhatsApp Business number: to new enquiries and trial visitors, and to members (welcome, payment receipts and renewal reminders)."
        actions={
          live ? (
            <p className="text-sm text-muted-foreground">
              <span className="text-lg font-semibold text-foreground tabular-nums">{usage.leadsReplied}</span> lead{usage.leadsReplied === 1 ? "" : "s"} replied {month === "last" ? "last month" : "this month"}
            </p>
          ) : undefined
        }
      />
      <WhatsAppBanner slug={slug} status={c?.status ?? null} hideLink />

      {!live ? (
        <Panel title="Connect your WhatsApp Business number" description="Messages go from the gym's own number. Meta bills your business directly for them, and GymPilot adds nothing.">
          <ul className="mb-4 grid gap-2 text-sm">
            {[
              "A first reply to every new enquiry, and reminders if they don't answer",
              "Free trial reminders: when it's booked, the evening before, and after the visit",
              "A welcome when a new member is added",
              "A receipt when a payment is recorded",
              "A reminder before a membership ends, and a note the day after it ended",
            ].map((t) => (
              <li key={t} className="flex gap-2.5">
                <span aria-hidden className="mt-[7px] size-[6px] shrink-0 rounded-full bg-foreground/40" />
                {t}
              </li>
            ))}
          </ul>
          <p className="mb-5 text-sm text-muted-foreground">Only people who agreed to WhatsApp messages get them. You choose which messages are on and can change the wording.</p>
          {!s.configured ? (
            <p className="text-sm text-muted-foreground">WhatsApp isn&apos;t set up on this server yet. Ask the GymPilot team to turn it on.</p>
          ) : canManage ? (
            <div>
              <Button asChild>
                <a href={connectHref}>
                  <MessageCircle aria-hidden /> Connect WhatsApp
                </a>
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">You need the gym&apos;s phone number to receive a code, and a Facebook account. A number already used in the WhatsApp Business app can be connected too.</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">An owner or manager can connect it.</p>
          )}
        </Panel>
      ) : (
        <div className="grid gap-10">
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Panel title={c.displayPhone} description={c.verifiedName} action={<ConnectionDot status={c.status} />}>
              <dl className="-my-3 divide-y">
                <Row label="Quality rating">{c.quality && c.quality !== "UNKNOWN" ? (QUALITY[c.quality] ?? c.quality) : <span className="text-muted-foreground">Not rated yet</span>}</Row>
                <Row label="Connected on">{formatDateTime(c.connectedAt, tz)}</Row>
                {c.coexistence && <Row label="WhatsApp Business app">Still in use on the phone</Row>}
              </dl>
              {canManage && (
                <div className="mt-5 flex flex-wrap gap-2 border-t pt-5">
                  {s.configured && (
                    <Button asChild size="sm" variant="outline">
                      <a href={connectHref}>Reconnect</a>
                    </Button>
                  )}
                  <DisconnectWhatsAppButton gymSlug={slug} phone={c.displayPhone} />
                </div>
              )}
            </Panel>

            <Panel title="Setup">
              <ol className="grid gap-4 text-sm">
                <Step done={!s.setup.paymentNeeded && anySent}>
                  Add a payment method in Meta&apos;s WhatsApp Manager (Meta bills your business directly).{" "}
                  {s.managePaymentUrl && (
                    <a href={s.managePaymentUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
                      Open WhatsApp Manager
                    </a>
                  )}
                  {s.setup.paymentNeeded && (
                    <StatusDot tone="warn" className="mt-1.5 text-sm whitespace-normal text-warn-text">
                      Meta refused a message for payment. Messages wait until it&apos;s added.
                    </StatusDot>
                  )}
                </Step>
                <Step done={s.setup.anyEnabled}>Switch on the messages you want below.</Step>
                <Step done={s.setup.members > 0 && notAgreed === 0}>
                  {s.setup.members === 0 ? "No members yet. Members you add with the WhatsApp tick get the messages you switch on." : `Members who agreed to WhatsApp messages: ${s.setup.consentedMembers} of ${s.setup.members}.`}
                  {canManage && notAgreed > 0 && (
                    <div className="mt-2">
                      <BulkConsentButton gymSlug={slug} gymName={ctx.gym.name} count={notAgreed} />
                    </div>
                  )}
                </Step>
              </ol>
            </Panel>
          </div>

          <section aria-labelledby="messages-title">
            <h2 id="messages-title" className="type-section">
              Messages
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Meta checks the wording of each message before it can go out.</p>
            {GROUPS.map((g) => (
              <section key={g.group} aria-labelledby={`messages-${g.group}`} className="mt-6">
                <h3 id={`messages-${g.group}`} className="text-[15px] font-semibold">
                  {g.title}
                </h3>
                <p className="mt-0.5 mb-3 max-w-3xl text-[13px] text-muted-foreground">{g.intro}</p>
                <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                  {templates
                    .filter((t) => t.group === g.group)
                    .map((t) => (
                      <MessageCard key={`${t.kind}:${t.pending?.body ?? ""}:${t.liveBody ?? ""}:${t.enabled}:${t.daysBefore}`} gymSlug={slug} t={t} canManage={canManage} />
                    ))}
                </div>
              </section>
            ))}
          </section>

          <Panel
            title="Usage"
            description="Costs are Meta's approximate figures. The invoice from Meta is final."
            action={
              <Segmented
                label="Month"
                items={[
                  { key: "this", label: "This month", href: base },
                  { key: "last", label: "Last month", href: `${base}?month=last` },
                ]}
                active={month}
              />
            }
          >
            <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-[13px] text-muted-foreground">
                    <tr className="border-b">
                      <th className="pb-2 font-normal">Message</th>
                      <th className="pb-2 text-right font-normal">Sent</th>
                      <th className="pb-2 text-right font-normal">Delivered</th>
                      <th className="pb-2 text-right font-normal">Read</th>
                      <th className="pb-2 text-right font-normal">Failed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {usage.byKind.map((k) => (
                      <tr key={k.kind}>
                        <td className="py-2.5 pr-3">{WA_KIND_LABEL[k.kind]}</td>
                        <td className="py-2.5 text-right tabular-nums">{k.sent}</td>
                        <td className="py-2.5 text-right tabular-nums">{k.delivered}</td>
                        <td className="py-2.5 text-right tabular-nums">{k.read}</td>
                        <td className={cn("py-2.5 text-right tabular-nums", k.failed > 0 && "text-bad-text")}>{k.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid content-start gap-3 text-sm">
                {usage.cost.length ? (
                  <dl className="divide-y">
                    {usage.cost.map((r) => (
                      <div key={r.category} className="flex items-baseline justify-between gap-3 py-2.5">
                        <dt className="capitalize">
                          {r.category.toLowerCase()} ({r.volume})
                        </dt>
                        <dd className="tabular-nums">{formatMoney(r.costMinor, usage.currency ?? "USD")}</dd>
                      </div>
                    ))}
                    <div className="flex items-baseline justify-between gap-3 py-2.5 font-medium">
                      <dt>Total</dt>
                      <dd className="tabular-nums">{formatMoney(usage.totalCostMinor, usage.currency ?? "USD")}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-muted-foreground">No cost from Meta for this month yet.</p>
                )}
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Last synced {usage.syncedAt ? formatDateTime(usage.syncedAt, tz) : "not yet"}
                  {canManage && <RefreshUsageButton gymSlug={slug} />}
                </p>
              </div>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-baseline gap-3 py-3 text-sm">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
