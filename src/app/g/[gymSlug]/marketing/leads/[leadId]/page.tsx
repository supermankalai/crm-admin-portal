import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { addDays, formatDate, formatDateTime, localDate } from "@/domain/dates";
import { isOpenStage, LEAD_ACTIVITY_LABELS, LEAD_GOAL_LABELS, LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, LOST_REASON_LABELS, PREFERRED_TIME_LABELS, type LeadStage } from "@/domain/marketing";
import type { MetaEventName } from "@/domain/meta";
import { formatMoney } from "@/domain/money";
import { NotFoundError } from "@/server/errors";
import { todayFor } from "@/server/services/members/shared";
import { getLead, leadFormOptions } from "@/server/services/marketing/queries";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { getMarketingSettings } from "@/server/services/marketing/trial";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { cn } from "@/lib/utils";
import { AssignSelect, AutomaticMessagesButton, BookTrialDialog, DeleteLeadDialog, FollowUpDialog, LeadDialog, LinkMemberButtons, LogButtons, MarkLostDialog, ReopenButton, StageMenu, type LeadFormInitial } from "../../lead-forms";
import { MetaBannerFor, NotInPlan, StageDot } from "../../marketing-shared";

const META_EVENTS: [MetaEventName, string][] = [
  ["lead", "Lead"],
  ["contacted", "Contacted"],
  ["trial_booked", "Trial booked"],
  ["trial_visited", "Trial visit"],
  ["joined", "Joined"],
];

export const metadata: Metadata = { title: "Lead" };

const BAR: LeadStage[] = ["NEW", "CONTACTED", "TRIAL_BOOKED", "TRIAL_VISITED", "JOINED"];

/** Where a lead agreed to WhatsApp messages, as the "Coming up by itself" panel says it. */
const AGREED_ON = { JOIN_FORM: "on the join page", STAFF: "on Add enquiry", META_FORM: "on a Facebook / Instagram form", GUEST_PASS: "when a member sent them a guest pass" } as const;

/** How far an automatic WhatsApp message got, in the history. */
const WA_STATUS_TEXT: Record<string, string> = { QUEUED: "waiting", SENDING: "sending", SENT: "sent", DELIVERED: "delivered", READ: "read", FAILED: "didn't send", CANCELLED: "cancelled" };

export default async function LeadPage({ params }: { params: Promise<{ gymSlug: string; leadId: string }> }) {
  const { gymSlug, leadId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="leads" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const lead = await getLead(ctx, leadId).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [options, settings] = await Promise.all([leadFormOptions(ctx), getMarketingSettings(ctx)]);
  const tz = ctx.gym.timezone;
  const canWrite = ctx.access.writable && !ctx.supportSessionId && hasPermission(ctx, "leads.manage");
  const canManage = hasPermission(ctx, "marketing.manage");
  const open = isOpenStage(lead.stage);
  const today = todayFor(ctx);
  const tomorrow10 = `${addDays(localDate(new Date(), tz), 1)}T10:00`;
  const reached = BAR.indexOf(lead.stage);
  const canSell = hasPermission(ctx, "payments.record") && lead.member && lead.stage !== "JOINED";

  const overdue = !!lead.nextFollowUpAt && lead.nextFollowUpAt < new Date();
  const auto = lead.automation;
  const editInitial: LeadFormInitial = {
    leadId: lead.id,
    firstName: lead.firstName,
    lastName: lead.lastName,
    phone: lead.phone,
    email: lead.email ?? "",
    source: lead.source,
    sourceDetail: lead.sourceDetail ?? "",
    referredByMemberId: lead.referredByMemberId ?? "",
    referredByName: lead.referredBy?.name ?? null,
    goal: lead.goal,
    preferredTime: lead.preferredTime,
    interestedPlanId: lead.interestedPlanId ?? "",
    note: lead.note ?? "",
    assignedToStaffId: lead.assignedTo?.id ?? "",
    marketingConsent: lead.marketingConsent,
    whatsappAgreed: !!auto.agreement,
    oldTickOnly: auto.oldTickOnly,
  };
  const added = lead.createdBy ? `by ${lead.createdBy}` : lead.createdVia === "JOIN_FORM" ? "from the join page" : lead.createdVia === "META" ? "from a lead ad" : "";

  return (
    <>
      <Link href={`${gymBase(slug)}/marketing`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Leads
      </Link>
      <PageHeader
        title={lead.name}
        description={`${LEAD_SOURCE_LABELS[lead.source]}${lead.sourceDetail ? `, ${lead.sourceDetail}` : ""}. Added ${formatDate(lead.createdAt, tz)}${added ? ` ${added}` : ""}.`}
        actions={
          canWrite && (
            <>
              <LeadDialog gymSlug={slug} timezone={tz} staff={options.staff} plans={options.plans} canAssignOthers={canManage} autoFirstReply={options.autoFirstReply} initial={editInitial} />
              {canManage && <DeleteLeadDialog gymSlug={slug} leadId={lead.id} hasProspect={!!lead.member?.prospect} />}
            </>
          )
        }
      />

      <MetaBannerFor ctx={ctx} />

      <section className="mb-4 animate-rise-in rounded-[22px] border bg-card p-5 shadow-card sm:p-6">
        {lead.stage === "LOST" ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <StatusDot tone="bad" className="text-sm whitespace-normal text-foreground">
              Lost{lead.lostReason ? `: ${LOST_REASON_LABELS[lead.lostReason]}` : ""}
              {lead.lostNote ? `, ${lead.lostNote}` : ""}
            </StatusDot>
            {canWrite && <ReopenButton gymSlug={slug} leadId={lead.id} />}
          </div>
        ) : (
          <ol className="grid grid-cols-5 gap-1.5 sm:gap-2" aria-label="Stage">
            {BAR.map((s, i) => (
              <li
                key={s}
                aria-current={s === lead.stage ? "step" : undefined}
                className={cn("grid content-start gap-2 text-center text-[11.5px] leading-tight sm:text-left sm:text-[13px]", i > reached ? "text-muted-foreground" : "text-foreground", s === lead.stage && "font-semibold")}
              >
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-foreground/10">
                  {i <= reached && <span className={cn("block h-full w-full animate-bar-reveal rounded-full", lead.stage === "JOINED" ? "bg-good" : "bg-foreground")} style={{ "--i": i } as CSSProperties} />}
                </span>
                {LEAD_STAGE_LABELS[s]}
              </li>
            ))}
          </ol>
        )}

        {canWrite && open && (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-5">
            <LogButtons gymSlug={slug} leadId={lead.id} />
            <FollowUpDialog gymSlug={slug} leadId={lead.id} defaultDueAt={tomorrow10} />
            {lead.stage !== "TRIAL_BOOKED" && lead.stage !== "TRIAL_VISITED" && (
              <BookTrialDialog gymSlug={slug} leadId={lead.id} today={today} trialDays={settings.trialDays} matchingMembers={lead.matchingMembers} canOverride={canManage} />
            )}
            {canSell && (
              <Button asChild size="sm">
                <Link href={`${gymBase(slug)}/payments/sell?memberId=${lead.member!.id}`}>Sell membership</Link>
              </Button>
            )}
            <StageMenu gymSlug={slug} leadId={lead.id} stage={lead.stage} />
            <MarkLostDialog gymSlug={slug} leadId={lead.id} />
          </div>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="grid gap-4">
          <Panel title="Details">
            <dl className="-my-3 divide-y">
              <Row label="Mobile">
                <a href={`tel:${lead.phone.replace(/\s/g, "")}`} className="font-medium underline-offset-4 hover:underline">
                  {lead.phone}
                </a>
              </Row>
              {lead.email && <Row label="Email">{lead.email}</Row>}
              <Row label="Stage">
                <StageDot stage={lead.stage} className="text-sm text-foreground" />
              </Row>
              <Row label="Assigned to">{canWrite && (canManage || !lead.assignedTo || lead.assignedTo.id === ctx.staffId) ? <AssignSelect gymSlug={slug} leadId={lead.id} staff={options.staff} value={lead.assignedTo?.id ?? null} /> : (lead.assignedTo?.name ?? "Nobody")}</Row>
              {lead.nextFollowUpAt && (
                <Row label="Next follow-up">
                  {overdue ? (
                    <StatusDot tone="bad" className="text-sm whitespace-normal text-bad-text">
                      Overdue, {formatDateTime(lead.nextFollowUpAt, tz)}
                    </StatusDot>
                  ) : (
                    formatDateTime(lead.nextFollowUpAt, tz)
                  )}
                  {lead.nextFollowUpNote && <span className="block text-muted-foreground">{lead.nextFollowUpNote}</span>}
                </Row>
              )}
              {lead.goal && <Row label="Goal">{LEAD_GOAL_LABELS[lead.goal]}</Row>}
              {lead.preferredTime && <Row label="Best time">{PREFERRED_TIME_LABELS[lead.preferredTime]}</Row>}
              {lead.interestedPlan && <Row label="Interested in">{lead.interestedPlan.name}</Row>}
              {lead.referredBy && (
                <Row label="Referred by">
                  <Link href={`${gymBase(slug)}/members/${lead.referredBy.id}`} className="font-medium underline-offset-4 hover:underline">
                    {lead.referredBy.name}
                  </Link>
                </Row>
              )}
              {lead.member && (
                <Row label={lead.member.prospect ? "Trial visitor" : "Member"}>
                  <Link href={`${gymBase(slug)}/members/${lead.member.id}`} className="font-medium underline-offset-4 hover:underline">
                    {lead.member.name} (#{lead.member.memberNumber})
                  </Link>
                </Row>
              )}
              {lead.joinedAt && (
                <Row label="Joined">
                  {formatDate(lead.joinedAt, tz)}
                  {lead.joinedAmountMinor !== null ? `, ${formatMoney(lead.joinedAmountMinor, ctx.gym.currency)}` : ""}
                </Row>
              )}
              <Row label="Offers by WhatsApp or SMS">{lead.marketingConsent ? "Agreed" : "Not agreed"}</Row>
              {lead.note && <Row label="Note">{lead.note}</Row>}
            </dl>
            {canWrite && open && lead.matchingMembers.length > 0 && (
              <div className="mt-5 grid gap-3 rounded-[16px] border bg-foreground/[0.025] p-4 text-sm">
                <p>{lead.matchingMembers.length > 1 ? "Several members share this phone number. Is it one of them?" : "A member has this phone number. Is it them? (Not linked automatically because they're a paying member.)"}</p>
                <LinkMemberButtons gymSlug={slug} leadId={lead.id} members={lead.matchingMembers} />
              </div>
            )}
          </Panel>

          <Panel title="Coming up by itself" description={auto.upcoming.length ? undefined : "Automatic WhatsApp messages and call tasks for this lead."}>
            <div className="grid gap-4 text-sm">
              {auto.agreement ? (
                <p>
                  Agreed to WhatsApp messages {AGREED_ON[auto.agreement.source]}, {formatDate(auto.agreement.at, tz)}
                  {auto.agreement.by ? ` (ticked by ${auto.agreement.by})` : ""}.
                </p>
              ) : auto.oldTickOnly ? (
                <p className="text-muted-foreground">Ticked on the join page for membership updates only.</p>
              ) : null}
              {auto.stopped && (
                <StatusDot tone="neutral" className="text-sm whitespace-normal text-foreground">
                  Stopped{auto.stopped.by ? ` by ${auto.stopped.by}` : ""}, {formatDateTime(auto.stopped.at, tz)}
                </StatusDot>
              )}
              {auto.blocked && !auto.stopped && (
                <StatusDot tone="warn" className="text-sm whitespace-normal text-foreground">
                  {auto.blocked}
                </StatusDot>
              )}
              {!auto.agreement && canWrite && open && (
                <LeadDialog
                  gymSlug={slug}
                  timezone={tz}
                  staff={options.staff}
                  plans={options.plans}
                  canAssignOthers={canManage}
                  autoFirstReply={options.autoFirstReply}
                  initial={editInitial}
                  trigger={(openForm) => (
                    <div>
                      <Button size="sm" variant="outline" onClick={openForm}>
                        <Pencil aria-hidden /> Record their WhatsApp agreement
                      </Button>
                    </div>
                  )}
                />
              )}
              {auto.upcoming.length > 0 ? (
                <ol aria-label="Coming up" className="grid gap-2.5">
                  {auto.upcoming.map((u) => (
                    <li key={`${u.label}:${u.at.toISOString()}`} className="grid grid-cols-[8.5rem_1fr] items-baseline gap-3">
                      <span className="text-[13px] text-muted-foreground tabular-nums">{formatDateTime(u.at, tz)}</span>
                      <span>{u.label}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                !auto.blocked && (
                  <p className="text-muted-foreground">
                    {auto.guest ? "Nothing planned. Guests don't get the enquiry messages: the member sent them the invite. Trial messages still go if you book a trial." : "Nothing planned."}
                  </p>
                )
              )}
              {auto.upcoming.length > 0 && (
                <p className="text-[13px] text-muted-foreground">
                  All of this stops if {lead.firstName} replies, books a trial, joins, is moved to Lost or you save a call as “Talked”.
                </p>
              )}
              {canWrite && (auto.canStop || auto.canResume) && (
                <div className="border-t pt-4">
                  <AutomaticMessagesButton gymSlug={slug} leadId={lead.id} firstName={lead.firstName} mode={auto.canResume ? "resume" : "stop"} />
                </div>
              )}
            </div>
          </Panel>

          {lead.meta && (
            <Panel
              title={lead.meta.platform === "ig" ? "Instagram lead ad" : "Facebook lead ad"}
              description={[lead.meta.campaignName && `Campaign ${lead.meta.campaignName}`, lead.meta.adId && `ad ${lead.meta.adId}`].filter(Boolean).join(", ") || undefined}
            >
              {lead.meta.test ? (
                <StatusDot tone="warn" className="text-sm whitespace-normal">
                  Test lead. Not counted, and nothing is sent to Meta.
                </StatusDot>
              ) : (
                <div className="grid gap-2">
                  <p className="text-[13px] text-muted-foreground">Sent to Meta</p>
                  <ul aria-label="Sent to Meta" className="flex flex-wrap gap-x-4 gap-y-2">
                    {META_EVENTS.filter(([e]) => lead.meta!.sent[e] !== undefined || lead.meta!.waiting.includes(e)).map(([e, label]) => {
                      const sentAt = lead.meta!.sent[e];
                      return (
                        <li key={e} title={sentAt ? formatDateTime(sentAt, tz) : "Waiting to send"}>
                          <StatusDot tone={sentAt !== undefined ? "good" : "neutral"} className="text-sm text-foreground">
                            <span>
                              {label}
                              {sentAt === undefined && <span className="text-muted-foreground">, waiting</span>}
                            </span>
                          </StatusDot>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </Panel>
          )}
        </div>

        <Panel title="History" className="lg:col-span-2">
          {lead.activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
          ) : (
            <ol aria-label="Lead history" className="relative grid gap-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
              {lead.activities.map((a, i) => (
                <li key={a.id} className="relative grid animate-row-in gap-0.5 pl-6" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
                  <span aria-hidden className={cn("absolute top-[5px] left-0 size-[11px] rounded-full border-2 border-card", a.automatic ? "bg-ring" : "bg-muted-foreground/50")} />
                  <span className="text-sm font-medium">{LEAD_ACTIVITY_LABELS[a.kind]}</span>
                  {a.body && <span className="text-sm break-words text-muted-foreground">{a.body}</span>}
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(a.at, tz)}
                    {a.automatic ? ", automatic" : a.staff ? `, ${a.staff}` : ""}
                    {a.waStatus ? `, ${WA_STATUS_TEXT[a.waStatus] ?? a.waStatus.toLowerCase()}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-baseline gap-3 py-3 text-sm">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
