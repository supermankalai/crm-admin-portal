import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { AssignSelect, BookTrialDialog, DeleteLeadDialog, FollowUpDialog, LeadDialog, LinkMemberButtons, LogButtons, MarkLostDialog, ReopenButton, StageMenu } from "../../lead-forms";
import { MetaBannerFor, NotInPlan, StageBadge } from "../../marketing-shared";

const META_EVENTS: [MetaEventName, string][] = [
  ["lead", "Lead"],
  ["contacted", "Contacted"],
  ["trial_booked", "Trial booked"],
  ["trial_visited", "Trial visit"],
  ["joined", "Joined"],
];

export const metadata: Metadata = { title: "Lead" };

const BAR: LeadStage[] = ["NEW", "CONTACTED", "TRIAL_BOOKED", "TRIAL_VISITED", "JOINED"];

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

  return (
    <>
      <Link href={`${gymBase(slug)}/marketing/leads`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Leads
      </Link>
      <PageHeader
        title={lead.name}
        description={`${LEAD_SOURCE_LABELS[lead.source]}${lead.sourceDetail ? ` · ${lead.sourceDetail}` : ""} · added ${formatDate(lead.createdAt, tz)}${lead.createdBy ? ` by ${lead.createdBy}` : lead.createdVia === "JOIN_FORM" ? " from the join page" : lead.createdVia === "META" ? " from a lead ad" : ""}`}
        actions={
          canWrite && (
            <>
              <LeadDialog
                gymSlug={slug}
                staff={options.staff}
                plans={options.plans}
                canAssignOthers={canManage}
                initial={{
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
                }}
              />
              {canManage && <DeleteLeadDialog gymSlug={slug} leadId={lead.id} hasProspect={!!lead.member?.prospect} />}
            </>
          )
        }
      />

      {lead.stage === "LOST" ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm">
          <StageBadge stage="LOST" />
          <span>
            {lead.lostReason ? LOST_REASON_LABELS[lead.lostReason] : "Lost"}
            {lead.lostNote ? `: ${lead.lostNote}` : ""}
          </span>
          {canWrite && <ReopenButton gymSlug={slug} leadId={lead.id} />}
        </div>
      ) : (
        <ol className="mb-4 grid grid-cols-5 gap-1 text-center text-xs" aria-label="Stage">
          {BAR.map((s, i) => (
            <li key={s} aria-current={s === lead.stage ? "step" : undefined} className={cn("rounded-md px-1 py-2", i <= reached ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground", s === lead.stage && "font-semibold ring-2 ring-primary ring-offset-2 ring-offset-background")}>
              {LEAD_STAGE_LABELS[s]}
            </li>
          ))}
        </ol>
      )}

      {canWrite && open && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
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

      <MetaBannerFor ctx={ctx} />
      {lead.meta && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-4 py-3 text-sm">
          <Badge variant="info">{lead.meta.platform === "ig" ? "Instagram lead ad" : "Facebook lead ad"}</Badge>
          {lead.meta.test && <Badge variant="warning">Test — not counted or sent to Meta</Badge>}
          {lead.meta.campaignName && <span className="min-w-0 truncate">Campaign: {lead.meta.campaignName}</span>}
          {lead.meta.adId && <span className="text-muted-foreground">Ad {lead.meta.adId}</span>}
          {!lead.meta.test && (
            <ul aria-label="Sent to Meta" className="flex flex-wrap items-center gap-1 sm:ml-auto">
              <li className="text-xs text-muted-foreground">Sent to Meta:</li>
              {META_EVENTS.filter(([e]) => lead.meta!.sent[e] !== undefined || lead.meta!.waiting.includes(e)).map(([e, label]) => {
                const sentAt = lead.meta!.sent[e];
                return (
                  <li key={e}>
                    <Badge variant={sentAt !== undefined ? "success" : "outline"} title={sentAt ? formatDateTime(sentAt, tz) : "Waiting to send"}>
                      {sentAt !== undefined && <Check aria-hidden />} {label}
                      {sentAt === undefined && <span className="sr-only"> (waiting)</span>}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm">
              <Row label="Mobile">
                <a href={`tel:${lead.phone.replace(/\s/g, "")}`} className="text-primary underline-offset-4 hover:underline">
                  {lead.phone}
                </a>
              </Row>
              {lead.email && <Row label="Email">{lead.email}</Row>}
              <Row label="Stage">
                <StageBadge stage={lead.stage} />
              </Row>
              <Row label="Assigned to">{canWrite && (canManage || !lead.assignedTo || lead.assignedTo.id === ctx.staffId) ? <AssignSelect gymSlug={slug} leadId={lead.id} staff={options.staff} value={lead.assignedTo?.id ?? null} /> : (lead.assignedTo?.name ?? "Nobody")}</Row>
              {lead.nextFollowUpAt && (
                <Row label="Next follow-up">
                  <span className={lead.nextFollowUpAt < new Date() ? "font-medium text-destructive" : undefined}>
                    {formatDateTime(lead.nextFollowUpAt, tz)}
                    {lead.nextFollowUpNote ? ` · ${lead.nextFollowUpNote}` : ""}
                  </span>
                </Row>
              )}
              {lead.goal && <Row label="Goal">{LEAD_GOAL_LABELS[lead.goal]}</Row>}
              {lead.preferredTime && <Row label="Best time">{PREFERRED_TIME_LABELS[lead.preferredTime]}</Row>}
              {lead.interestedPlan && <Row label="Interested in">{lead.interestedPlan.name}</Row>}
              {lead.referredBy && (
                <Row label="Referred by">
                  <Link href={`${gymBase(slug)}/members/${lead.referredBy.id}`} className="text-primary underline-offset-4 hover:underline">
                    {lead.referredBy.name}
                  </Link>
                </Row>
              )}
              {lead.member && (
                <Row label={lead.member.prospect ? "Trial visitor" : "Member"}>
                  <Link href={`${gymBase(slug)}/members/${lead.member.id}`} className="text-primary underline-offset-4 hover:underline">
                    {lead.member.name} (#{lead.member.memberNumber})
                  </Link>
                </Row>
              )}
              {lead.joinedAt && (
                <Row label="Joined">
                  {formatDate(lead.joinedAt, tz)}
                  {lead.joinedAmountMinor !== null ? ` · ${formatMoney(lead.joinedAmountMinor, ctx.gym.currency)}` : ""}
                </Row>
              )}
              <Row label="Offers by WhatsApp/SMS">{lead.marketingConsent ? "Agreed" : "Not agreed"}</Row>
              {lead.note && <Row label="Note">{lead.note}</Row>}
            </dl>
            {canWrite && open && lead.matchingMembers.length > 0 && (
              <div className="mt-4 grid gap-2 rounded-lg border p-3 text-sm">
                <p>{lead.matchingMembers.length > 1 ? "Several members share this phone number. Is it one of them?" : "A member has this phone number. Is it them? (Not linked automatically because they're a paying member.)"}</p>
                <LinkMemberButtons gymSlug={slug} leadId={lead.id} members={lead.matchingMembers} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>History</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-3 text-sm">
              {lead.activities.map((a) => (
                <li key={a.id} className={cn("grid gap-0.5 border-l-2 pl-3", a.automatic ? "border-sky-500" : "border-border")}>
                  <span>
                    <span className={cn("font-medium", a.automatic && "text-sky-700 dark:text-sky-400")}>
                      {a.automatic ? "Auto · " : ""}
                      {LEAD_ACTIVITY_LABELS[a.kind]}
                    </span>
                    {a.body ? <span className="text-muted-foreground"> — {a.body}</span> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(a.at, tz)}
                    {a.staff ? ` · ${a.staff}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] items-center gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
