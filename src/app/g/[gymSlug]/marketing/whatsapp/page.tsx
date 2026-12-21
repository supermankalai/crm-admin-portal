import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Circle, MessageCircle } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { WA_KIND_LABEL } from "@/domain/whatsapp";
import { gymBase } from "@/lib/gym-url";
import { publicUrl } from "@/server/http/public-url";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { whatsappTab } from "@/server/services/whatsapp/history";
import { usageView } from "@/server/services/whatsapp/usage";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarketingTabs, NotInPlan, WhatsAppBanner } from "../marketing-shared";
import { BulkConsentButton, DisconnectWhatsAppButton, MessageCard, RefreshUsageButton } from "./whatsapp-client";

export const metadata: Metadata = { title: "WhatsApp" };

const QUALITY: Record<string, string> = { GREEN: "High", YELLOW: "Medium", RED: "Low" };

function StatusBadge({ status }: { status: string }) {
  if (status === "CONNECTED") return <Badge variant="success">Connected</Badge>;
  if (status === "PAYMENT_NEEDED") return <Badge variant="warning">Payment needed</Badge>;
  if (status === "NEEDS_RECONNECT") return <Badge variant="danger">Needs reconnecting</Badge>;
  return <Badge variant="outline">Disconnected</Badge>;
}

function Step({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="To do" />}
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
      <PageHeader title="WhatsApp" description="Automatic messages to your members from your own WhatsApp Business number: welcome, payment receipts and renewal reminders." />
      <MarketingTabs slug={slug} active="whatsapp" canManage={hasPermission(ctx, "marketing.manage")} />
      <WhatsAppBanner slug={slug} status={c?.status ?? null} hideLink />

      {!live ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageCircle className="size-5" aria-hidden /> Connect your WhatsApp Business number
            </CardTitle>
            <CardDescription>Messages go from the gym&apos;s own number. Meta bills your business directly for them; GymPilot adds nothing.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <ul className="grid gap-1">
              <li>• A welcome when a new member is added</li>
              <li>• A receipt when a payment is recorded</li>
              <li>• A reminder before a membership ends, and a note the day after it ended</li>
            </ul>
            <p className="text-muted-foreground">Only members who agreed to WhatsApp messages get them. You choose which messages are on and can change the wording.</p>
            {!s.configured ? (
              <p className="text-muted-foreground">WhatsApp isn&apos;t set up on this server yet. Ask the GymPilot team to turn it on.</p>
            ) : canManage ? (
              <div>
                <a href={connectHref} className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                  <MessageCircle className="size-4" aria-hidden /> Connect WhatsApp
                </a>
                <p className="mt-2 text-xs text-muted-foreground">You need the gym&apos;s phone number to receive a code, and a Facebook account. A number already used in the WhatsApp Business app can be connected too.</p>
              </div>
            ) : (
              <p className="text-muted-foreground">An owner or manager can connect it.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {c.displayPhone} <StatusBadge status={c.status} />
                </CardTitle>
                <CardDescription>{c.verifiedName}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Quality rating</dt>
                  <dd>{c.quality && c.quality !== "UNKNOWN" ? (QUALITY[c.quality] ?? c.quality) : "Not rated yet"}</dd>
                  <dt className="text-muted-foreground">Connected</dt>
                  <dd>{formatDateTime(c.connectedAt, tz)}</dd>
                  {c.coexistence && (
                    <>
                      <dt className="text-muted-foreground">WhatsApp Business app</dt>
                      <dd>Still in use on the phone</dd>
                    </>
                  )}
                </dl>
                {canManage && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {s.configured && (
                      <a href={connectHref} className="inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                        Reconnect
                      </a>
                    )}
                    <DisconnectWhatsAppButton gymSlug={slug} phone={c.displayPhone} />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Setup</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="grid gap-3 text-sm">
                  <Step done={!s.setup.paymentNeeded && anySent}>
                    Add a payment method in Meta&apos;s WhatsApp Manager (Meta bills your business directly).{" "}
                    {s.managePaymentUrl && (
                      <a href={s.managePaymentUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
                        Open WhatsApp Manager
                      </a>
                    )}
                    {s.setup.paymentNeeded && (
                      <p className="mt-1 flex items-center gap-1 text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="size-4" aria-hidden /> Meta refused a message for payment. Messages wait until it&apos;s added.
                      </p>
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
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {templates.map((t) => (
              <MessageCard key={`${t.kind}:${t.pending?.body ?? ""}:${t.liveBody ?? ""}:${t.enabled}:${t.daysBefore}`} gymSlug={slug} t={t} canManage={canManage} />
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-3">
                Usage
                <span className="flex gap-1 text-sm font-normal">
                  <Link href={base} aria-current={month === "this" ? "page" : undefined} className={month === "this" ? "font-semibold" : "text-muted-foreground hover:underline"}>
                    This month
                  </Link>
                  <span aria-hidden>·</span>
                  <Link href={`${base}?month=last`} aria-current={month === "last" ? "page" : undefined} className={month === "last" ? "font-semibold" : "text-muted-foreground hover:underline"}>
                    Last month
                  </Link>
                </span>
              </CardTitle>
              <CardDescription>Costs are Meta&apos;s approximate figures — the invoice from Meta is final.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-2">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="font-normal">Message</th>
                    <th className="text-right font-normal">Sent</th>
                    <th className="text-right font-normal">Delivered</th>
                    <th className="text-right font-normal">Read</th>
                    <th className="text-right font-normal">Failed</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.byKind.map((k) => (
                    <tr key={k.kind}>
                      <td>{WA_KIND_LABEL[k.kind]}</td>
                      <td className="text-right tabular-nums">{k.sent}</td>
                      <td className="text-right tabular-nums">{k.delivered}</td>
                      <td className="text-right tabular-nums">{k.read}</td>
                      <td className="text-right tabular-nums">{k.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="grid content-start gap-2 text-sm">
                {usage.cost.length ? (
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                    {usage.cost.map((r) => (
                      <div key={r.category} className="contents">
                        <dt className="capitalize">
                          {r.category.toLowerCase()} ({r.volume})
                        </dt>
                        <dd className="text-right tabular-nums">{formatMoney(r.costMinor, usage.currency ?? "USD")}</dd>
                      </div>
                    ))}
                    <dt className="font-medium">Total</dt>
                    <dd className="text-right font-medium tabular-nums">{formatMoney(usage.totalCostMinor, usage.currency ?? "USD")}</dd>
                  </dl>
                ) : (
                  <p className="text-muted-foreground">No cost from Meta for this month yet.</p>
                )}
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Last synced: {usage.syncedAt ? formatDateTime(usage.syncedAt, tz) : "Not yet"}
                  {canManage && <RefreshUsageButton gymSlug={slug} />}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
