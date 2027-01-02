import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { ArrowUpCircle, CalendarPlus, HeartPulse, Repeat } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { LinkTabs } from "@/components/link-tabs";
import { MemberAvatar } from "@/components/members/member-avatar";
import { MembershipRing } from "@/components/members/membership-ring";
import { VisitCalendar } from "@/components/members/visit-calendar";
import { StatusDot } from "@/components/status-dot";
import { TestBadge } from "@/components/test-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatInvoiceNumber } from "@/domain/billing";
import { ageOn, diffDays, formatDate, formatDateTime, localDate, toDateString } from "@/domain/dates";
import { monthName, whenFrom } from "@/domain/desk";
import { dueAction, memberRowStatus, renewOffer, usualVisitTime, visitCalendar, type RowTone } from "@/domain/member-list";
import { formatMemberNumber } from "@/domain/member-search";
import { daysRemaining, type MembershipState } from "@/domain/membership";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { ROLE_LABELS } from "@/domain/permissions";
import { cn } from "@/lib/utils";
import { ALL_PAYMENT_METHOD_LABELS } from "@/lib/validation/payments";
import { NotFoundError } from "@/server/errors";
import { memberDeviceAccess } from "@/server/services/biometric/devices";
import { memberAppStatus } from "@/server/services/member-app-invites";
import { memberVisitDays } from "@/server/services/members/overview";
import { getMemberProfile } from "@/server/services/members/profile";
import { pendingFreezeRequests } from "@/server/services/members/freeze-requests";
import { listTrainers } from "@/server/services/pt/clients";
import { listPackages, memberPackages } from "@/server/services/pt/packages";
import { memberWhatsApp } from "@/server/services/whatsapp/history";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { SellPackageDialog } from "../../pt/package-forms";
import { PtClientView } from "../../pt/pt-client-view";
import { DietTab } from "./diet-tab";
import { MemberPackagesList } from "../../pt/pt-shared";
import { EnrollmentWatch } from "./enrollment-watch";
import { FingerprintCard } from "./fingerprint-card";
import { FreezeRequestCard } from "./freeze-request-card";
import { BiometricHeaderButton, PtHeaderButton } from "./header-actions";
import { MemberActions } from "./member-actions";
import { MemberAppCard } from "./member-app-card";
import { MembershipActions } from "./membership-actions";
import { NoteForm } from "./note-form";
import { WhatsAppCard } from "./whatsapp-card";

export const metadata: Metadata = { title: "Member" };

const TABS = ["overview", "memberships", "payments", "attendance", "pt", "diet", "notes", "details"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = { overview: "Overview", memberships: "Memberships", payments: "Payments", attendance: "Attendance", pt: "Personal training", diet: "Diet", notes: "Notes", details: "Details" };

const CHECK_IN_METHOD: Record<string, string> = { QR: "QR code", MEMBER_ID: "Member ID", NAME_SEARCH: "Name search", BIOMETRIC: "Device" };
const CHECK_IN_RESULT: Record<string, { text: string; tone: RowTone }> = {
  ALLOWED: { text: "Checked in", tone: "good" },
  DENIED_EXPIRED: { text: "Turned away, expired", tone: "bad" },
  DENIED_FROZEN: { text: "Turned away, frozen", tone: "info" },
  DENIED_NO_MEMBERSHIP: { text: "Turned away, no membership", tone: "warn" },
};
const PAYMENT_STATUS: Record<string, { text: string; tone: RowTone }> = {
  COMPLETED: { text: "Paid", tone: "good" },
  PARTIALLY_REFUNDED: { text: "Part refunded", tone: "warn" },
  REFUNDED: { text: "Refunded", tone: "neutral" },
  VOID: { text: "Void", tone: "neutral" },
};
/** Recent-payment tiles: stacked on phones, side by side from `sm` (literal classes for Tailwind). */
const TILE_COLUMNS: Record<number, string> = { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" };
const WHATSAPP_STATUS: Record<string, { text: string; tone: RowTone }> = {
  QUEUED: { text: "Waiting", tone: "neutral" },
  SENDING: { text: "Sending", tone: "neutral" },
  SENT: { text: "Sent", tone: "info" },
  DELIVERED: { text: "Delivered", tone: "good" },
  READ: { text: "Read", tone: "good" },
  FAILED: { text: "Failed", tone: "bad" },
  CANCELLED: { text: "Cancelled", tone: "neutral" },
  EXPIRED: { text: "Not sent (too late)", tone: "neutral" },
};

function membershipState(state: MembershipState, cancelling: boolean, startDate: string): { text: string; tone: RowTone } {
  if (state === "active") return cancelling ? { text: "Cancelling", tone: "warn" } : { text: "Active", tone: "good" };
  if (state === "frozen") return { text: "Frozen", tone: "info" };
  if (state === "upcoming") return { text: `Starts ${formatDate(startDate)}`, tone: "neutral" };
  if (state === "expired") return { text: "Expired", tone: "bad" };
  return { text: "Cancelled", tone: "neutral" };
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children || <span className="text-muted-foreground">Not given</span>}</dd>
    </div>
  );
}

function Block({ id, title, action, children, className }: { id?: string; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn(id && "scroll-mt-24", className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-section">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} scroll={false} className="text-sm font-semibold underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

export default async function MemberProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ gymSlug: string; memberId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { gymSlug, memberId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "members.view")) return <AccessDenied what="members" />;
  const profile = await getMemberProfile(ctx, memberId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const { member, today, permissions } = profile;
  const name = `${member.firstName} ${member.lastName}`;
  const tz = ctx.gym.timezone;
  const currency = ctx.gym.currency;
  const money = (minor: number) => formatMoneyFigure(minor, currency);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const canSell = writable && hasPermission(ctx, "payments.record");
  const canEditMember = hasPermission(ctx, "members.edit") || hasPermission(ctx, "members.editContact");
  const freezeRequests = await pendingFreezeRequests(ctx, memberId);

  // PT packages: for whoever sells them (front desk too) or coaches. The header's PT button needs them on every tab.
  const showPt = hasPermission(ctx, "payments.record") || hasPermission(ctx, "workouts.manage");
  const [ptPackages, ptCatalog, ptTrainers] = await Promise.all([
    showPt ? memberPackages(ctx, member.id) : Promise.resolve(null),
    showPt && canSell ? listPackages(ctx, { activeOnly: true }) : Promise.resolve([]),
    showPt && canSell ? listTrainers(ctx) : Promise.resolve([]),
  ]);
  // Personal training: for members with a trainer or a PT package, shown to managers and the member's own trainers.
  const canCoach = hasPermission(ctx, "workouts.manage") && !!ctx.staffId && (hasPermission(ctx, "pt.manage") || profile.trainers.some((t) => t.id === ctx.staffId));
  const hasPt = profile.trainers.length > 0 || (ptPackages?.length ?? 0) > 0;

  const requested = (await searchParams).tab as Tab | undefined;
  const available = TABS.filter((t) => (t === "payments" ? permissions.canSeePayments : t === "notes" ? permissions.canSeeNotes : t === "pt" ? canCoach && hasPt : t === "diet" ? canCoach : true));
  const tab: Tab = requested && available.includes(requested) ? requested : "overview";
  const base = `${gymBase(gymSlug)}/members/${memberId}`;
  const tabHref = (t: Tab) => (t === "overview" ? base : `${base}?tab=${t}`);
  const sellHref = `${gymBase(gymSlug)}/payments/sell?memberId=${member.id}`;

  // The membership that governs today (active, else frozen), else the latest one.
  const current = profile.memberships.find((m) => m.state === "active") ?? profile.memberships.find((m) => m.state === "frozen") ?? null;
  const governing = current ?? profile.memberships.find((m) => m.state === "upcoming") ?? profile.memberships[0] ?? null;
  const renewal = current ? profile.memberships.find((m) => m.id !== current.id && m.startDate > current.startDate && m.state !== "cancelled") : undefined;
  const status = memberRowStatus(
    {
      prospect: member.prospect,
      status: profile.status,
      startDate: governing?.startDate ?? null,
      endDate: governing?.endDate ?? null,
      cancelling: !!governing?.cancelledAt,
      renewed: !!renewal,
    },
    today
  );
  const lastVisit = profile.checkIns.find((c) => c.result === "ALLOWED")?.checkedInAt ?? null;
  const lastVisitText = !lastVisit
    ? "No visits yet"
    : localDate(lastVisit, tz) === today
      ? `In today at ${new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(lastVisit)}`
      : `Last visit ${whenFrom(localDate(lastVisit, tz), today)}`;
  const due = profile.openInvoices.reduce((sum, i) => sum + i.totalMinor - i.amountPaidMinor, 0);
  const dueButton = permissions.canSeePayments ? dueAction(profile.openInvoices, canSell) : null;
  // Renew offers the member's own plan at today's price with tax, preselected on the sell page.
  const renew = renewOffer(governing?.plan ?? null, ctx.gym.taxRateBps);
  const renewHref = renew.planId ? `${sellHref}&planId=${renew.planId}` : sellHref;
  const renewLabel = renew.totalMinor !== null ? `Renew for ${money(renew.totalMinor)}` : "Renew";
  // Upgrades and transfers change the membership in use today (not frozen, not being cancelled).
  const changeable = (m: { state: MembershipState; cancelledAt: Date | null }) => m.state === "active" && !m.cancelledAt;
  const canTransfer = canSell && hasPermission(ctx, "members.edit");
  const changeHref = (what: "upgrade" | "transfer" | "extend", membershipId: string) => `${gymBase(gymSlug)}/members/${member.id}/${what}?membership=${membershipId}`;

  const showOverview = tab === "overview";
  const [visits, app, deviceAccess, whatsapp] = await Promise.all([
    showOverview || tab === "attendance" ? memberVisitDays(ctx, member.id) : Promise.resolve(null),
    tab === "details" && ctx.plan?.features.memberApp ? memberAppStatus(ctx, member.id) : Promise.resolve(null),
    // The header's biometric button needs this on every tab.
    !member.prospect ? memberDeviceAccess(ctx, member.id) : Promise.resolve(null),
    showOverview || tab === "details" ? memberWhatsApp(ctx, member.id) : Promise.resolve(null),
  ]);

  const month = today.slice(0, 7);
  const visitsThisMonth = visits ? visits.days.filter((d) => d.startsWith(month)).length : 0;
  const usual = visits ? usualVisitTime(visits.hours) : null;
  const calendar = visits ? visitCalendar(visits.days, today) : null;
  const calendarSummary = visits ? `${visits.days.length} ${visits.days.length === 1 ? "day" : "days"} with a visit in the last 26 weeks` : "";

  const attendance = calendar && (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">
          {visitsThisMonth} {visitsThisMonth === 1 ? "visit" : "visits"} in {monthName(today)}
        </span>
        {usual && `, usually ${usual}`}. {profile.visits.total} in total.
      </p>
      <VisitCalendar columns={calendar} summary={calendarSummary} />
    </>
  );

  const canEnroll = writable && hasPermission(ctx, "checkin.perform");

  return (
    <EnrollmentWatch gymSlug={gymSlug} memberId={member.id} firstName={member.firstName} canPoll={canEnroll} devices={deviceAccess?.devices ?? []}>
    <div className="grid grid-cols-1 gap-6">
      <section aria-labelledby="member-name" className="rounded-[22px] border bg-card shadow-card">
        <header className="flex flex-wrap items-start gap-4 px-5 pt-5 sm:px-7 sm:pt-7">
          <MemberAvatar name={name} gymSlug={gymSlug} photoFileId={member.photoFileId} size="xl" shape="square" />
          <div className="min-w-0 flex-1 basis-56">
            <h1 id="member-name" className="type-title break-words">
              {name}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <StatusDot tone={status.tone} className="text-[13px] font-medium text-foreground">
                {status.text}
              </StatusDot>
              <span className="font-mono">{formatMemberNumber(member.memberNumber)}</span>
              {member.phone && <span>{member.phone}</span>}
              <span>{lastVisitText}</span>
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Member since {formatDate(member.joinedAt, tz)}
              {profile.trainers.length > 0 && `, trains with ${profile.trainers.map((t) => t.name).join(", ")}`}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {/* On a phone these two share a row of their own. */}
            <div className="flex w-full gap-2 empty:hidden *:flex-1 sm:w-auto sm:*:flex-none">
              {deviceAccess && (
                <BiometricHeaderButton
                  gymSlug={gymSlug}
                  memberId={member.id}
                  firstName={member.firstName}
                  access={deviceAccess}
                  membershipText={status.text}
                  canEnroll={canEnroll}
                  canEditDoor={writable && hasPermission(ctx, "members.edit")}
                  fingerprintHref={`${base}#fingerprint`}
                />
              )}
              <PtHeaderButton
                gymSlug={gymSlug}
                today={today}
                currency={currency}
                taxRateBps={ctx.gym.taxRateBps}
                catalog={ptCatalog}
                trainers={ptTrainers}
                member={{ id: member.id, name }}
                packages={ptPackages}
                canSell={canSell}
                packagesHref={`${base}#pt-packages`}
              />
            </div>
            {dueButton && (
              <Button asChild variant="outline">
                <Link href={dueButton.invoiceId ? `${gymBase(gymSlug)}/invoices/${dueButton.invoiceId}` : tabHref("payments")}>
                  {dueButton.kind === "collect" ? `Collect ${money(dueButton.dueMinor)}` : `${money(dueButton.dueMinor)} due`}
                </Link>
              </Button>
            )}
            {canSell && (
              <Button asChild className="flex-1 sm:flex-none">
                <Link href={current ? renewHref : sellHref}>{current ? "Renew" : "Sell membership"}</Link>
              </Button>
            )}
            {writable && (
              <MemberActions
                gymSlug={gymSlug}
                memberId={member.id}
                memberName={name}
                canEdit={canEditMember}
                canDelete={hasPermission(ctx, "members.delete")}
                canUploadPhoto={canEditMember}
              />
            )}
          </div>
        </header>

        {member.hasHealthNotes && permissions.canSeeHealth && (
          <div role="note" className="mx-5 mt-5 flex items-start gap-3 rounded-[14px] bg-warn/10 p-3 text-sm sm:mx-7">
            <HeartPulse className="mt-0.5 size-4 shrink-0 text-warn-text" aria-hidden />
            <p>
              <span className="font-semibold">Health note: </span>
              {member.healthNotes}
            </p>
          </div>
        )}

        {freezeRequests.length > 0 && (
          <div className="mx-5 mt-5 grid gap-3 sm:mx-7">
            {freezeRequests.map((r) => (
              <FreezeRequestCard key={r.id} gymSlug={gymSlug} memberId={memberId} request={r} today={today} canDecide={writable && hasPermission(ctx, "members.edit")} />
            ))}
          </div>
        )}

        <div className="mt-5 px-5 sm:px-7">
          <LinkTabs
            label="Member sections"
            active={tab}
            tabs={available.map((t) => ({
              key: t,
              label: TAB_LABELS[t],
              href: tabHref(t),
              count: t === "memberships" ? profile.memberships.length : t === "notes" ? profile.notes.length : undefined,
            }))}
          />
        </div>

        {tab === "pt" || tab === "diet" ? (
          <div className="h-5" />
        ) : (
        <div key={tab} className="animate-page-in p-5 sm:p-7">
          {tab === "overview" && (
            <div className="grid grid-cols-1 gap-x-10 gap-y-9 xl:grid-cols-2">
              <Block title="Membership" action={profile.memberships.length > 0 && <TextLink href={tabHref("memberships")}>All memberships</TextLink>}>
                {current ? (
                  <div className="flex flex-wrap items-center gap-5">
                    <MembershipRing
                      left={daysRemaining(current, today)}
                      total={diffDays(current.startDate, current.endDate) + 1}
                      tone={current.state === "frozen" ? "info" : status.tone === "neutral" ? "good" : status.tone}
                    />
                    <div className="grid min-w-0 flex-1 basis-40 gap-1.5 text-sm">
                      <p className="font-semibold">{current.planName}</p>
                      <p className="text-muted-foreground">
                        {formatDate(current.startDate)} to {formatDate(current.endDate)}
                      </p>
                      {current.classCreditsRemaining !== null && (
                        <p className="text-muted-foreground">
                          {current.classCreditsRemaining} {current.classCreditsRemaining === 1 ? "class" : "classes"} left
                        </p>
                      )}
                      {current.state === "frozen" && (
                        <StatusDot tone="info">
                          Frozen until {formatDate(current.freezes.find((f) => f.startDate <= today && f.endDate >= today)?.endDate ?? current.endDate)}
                        </StatusDot>
                      )}
                      {current.cancelledAt && !renewal && <StatusDot tone="warn">Cancelling, ends {formatDate(current.endDate)}</StatusDot>}
                      {renewal && (
                        <StatusDot tone="good">
                          {renewal.planName} booked from {formatDate(renewal.startDate)}
                        </StatusDot>
                      )}
                      {canSell && (!renewal || current.canExtend) && (
                        <div className="mt-1 flex flex-wrap gap-2">
                          {!renewal && (
                            <Button asChild size="sm" variant="outline">
                              <Link href={renewHref}>{renewLabel}</Link>
                            </Button>
                          )}
                          {!renewal && changeable(current) && current.canUpgrade && (
                            <Button asChild size="sm" variant="ghost">
                              <Link href={changeHref("upgrade", current.id)}>
                                <ArrowUpCircle aria-hidden /> Upgrade
                              </Link>
                            </Button>
                          )}
                          {current.canExtend && (
                            <Button asChild size="sm" variant="ghost">
                              <Link href={changeHref("extend", current.id)}>
                                <CalendarPlus aria-hidden /> Extend
                              </Link>
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : governing ? (
                  <div className="grid gap-2 text-sm">
                    <p className="font-semibold">{governing.planName}</p>
                    <StatusDot tone={status.tone}>
                      {governing.state === "upcoming" ? `Starts ${formatDate(governing.startDate)}` : `Ended ${formatDate(governing.endDate)}`}
                    </StatusDot>
                    {canSell && governing.state !== "upcoming" && (
                      <Button asChild size="sm" className="mt-1 justify-self-start">
                        <Link href={renewHref}>{renewLabel}</Link>
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-2 text-sm">
                    <p className="text-muted-foreground">{member.prospect ? "Here on a trial visit, with no membership yet." : "No membership yet."}</p>
                    {canSell && (
                      <Button asChild size="sm" className="justify-self-start">
                        <Link href={sellHref}>Sell a membership</Link>
                      </Button>
                    )}
                  </div>
                )}
              </Block>

              <Block title="Attendance" action={<TextLink href={tabHref("attendance")}>All check-ins</TextLink>}>
                {attendance}
              </Block>

              {deviceAccess && (
                <Block
                  id="fingerprint"
                  title="Fingerprint"
                  action={
                    <span className="text-sm text-muted-foreground">
                      Device ID <span className="font-mono font-medium text-foreground">{deviceAccess.pin}</span>
                      {deviceAccess.linked && " (linked by hand)"}
                    </span>
                  }
                >
                  <FingerprintCard
                    gymSlug={gymSlug}
                    memberId={member.id}
                    firstName={member.firstName}
                    access={deviceAccess}
                    timeZone={tz}
                    membershipText={status.text}
                    canEnroll={canEnroll}
                    canEditDoor={writable && hasPermission(ctx, "members.edit")}
                  />
                </Block>
              )}

              {permissions.canSeePayments && (
                <Block title="Payments" action={profile.payments.length > 0 && <TextLink href={tabHref("payments")}>All payments</TextLink>}>
                  <div className="mb-3">
                    {due > 0 ? <StatusDot tone="warn">{money(due)} due</StatusDot> : <StatusDot tone="good">Nothing due</StatusDot>}
                  </div>
                  {profile.payments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No payments yet.</p>
                  ) : (
                    <ul className={cn("grid divide-y overflow-hidden rounded-[14px] border sm:divide-x sm:divide-y-0", TILE_COLUMNS[Math.min(profile.payments.length, 3)])}>
                      {profile.payments.slice(0, 3).map((p) => (
                        <li key={p.id} className="flex items-start justify-between gap-3 px-3.5 py-3 sm:block">
                          <p className="type-fig text-[1.375rem] font-normal">{money(p.amountMinor)}</p>
                          <div className="text-right text-xs text-muted-foreground sm:mt-1.5 sm:text-left">
                            <p>{formatDate(localDate(p.receivedAt, tz))}</p>
                            <p>{ALL_PAYMENT_METHOD_LABELS[p.method as keyof typeof ALL_PAYMENT_METHOD_LABELS] ?? p.method}</p>
                            {p.status !== "COMPLETED" && (
                              <StatusDot tone={PAYMENT_STATUS[p.status]?.tone ?? "neutral"} className="mt-1 text-xs">
                                {PAYMENT_STATUS[p.status]?.text ?? p.status}
                              </StatusDot>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Block>
              )}

              {whatsapp && whatsapp.messages.length > 0 && (
                <Block title="WhatsApp" action={<TextLink href={tabHref("details")}>All messages</TextLink>}>
                  <ul className="grid gap-2.5">
                    {whatsapp.messages.slice(0, 3).map((m) => {
                      const s = WHATSAPP_STATUS[m.status] ?? { text: m.status, tone: "neutral" as const };
                      return (
                        <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                          <span className="min-w-0 truncate font-medium">{m.label}</span>
                          <span className="flex items-center gap-3">
                            <span className="text-xs text-muted-foreground">{formatDate(localDate(m.sentAt ?? m.createdAt, tz))}</span>
                            <StatusDot tone={s.tone}>{s.text}</StatusDot>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </Block>
              )}
            </div>
          )}

          {tab === "memberships" &&
            (profile.memberships.length === 0 ? (
              <EmptyState title="No memberships yet" description={canSell ? "Use Sell membership to start one." : undefined} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Plan</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead>Freezes</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profile.memberships.map((m) => {
                    const s = m.endReason
                      ? { text: m.endReason === "UPGRADED" ? "Upgraded" : "Transferred", tone: "neutral" as RowTone }
                      : membershipState(m.state, !!m.cancelledAt, m.startDate);
                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <span className="font-medium">{m.planName}</span>
                          {m.isTest && <TestBadge />}
                          {m.classCreditsRemaining !== null && <span className="block text-xs text-muted-foreground">{m.classCreditsRemaining} classes left</span>}
                          {m.changedFrom && (
                            <span className="block text-xs text-muted-foreground">
                              {m.changedFrom.otherMember ? (
                                <>
                                  Transferred from{" "}
                                  <Link href={`${gymBase(gymSlug)}/members/${m.changedFrom.otherMember.id}?tab=memberships`} className="font-medium text-foreground underline-offset-4 hover:underline">
                                    {m.changedFrom.otherMember.name}
                                  </Link>
                                </>
                              ) : (
                                `Upgraded from ${m.changedFrom.planName}`
                              )}
                            </span>
                          )}
                          {m.changedTo && (
                            <span className="block text-xs text-muted-foreground">
                              {m.changedTo.otherMember ? (
                                <>
                                  Days transferred to{" "}
                                  <Link href={`${gymBase(gymSlug)}/members/${m.changedTo.otherMember.id}?tab=memberships`} className="font-medium text-foreground underline-offset-4 hover:underline">
                                    {m.changedTo.otherMember.name}
                                  </Link>
                                </>
                              ) : (
                                `Upgraded to ${m.changedTo.planName}, unused days given as credit`
                              )}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {formatDate(m.startDate)} to {formatDate(m.endDate)}
                          {m.cancelReason && !m.endReason && <span className="block text-muted-foreground">Cancelled: {m.cancelReason}</span>}
                        </TableCell>
                        <TableCell>
                          <StatusDot tone={s.tone}>{s.text}</StatusDot>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(m.priceMinor, currency)}</TableCell>
                        <TableCell className="text-xs">
                          {m.freeze.allowed ? `${m.freeze.usedDays} of ${m.freeze.maxDays} days used` : "Not allowed"}
                          {m.freezes.map((f) => (
                            <span key={f.id} className="block text-muted-foreground">
                              {formatDate(f.startDate)} to {formatDate(f.endDate)}
                            </span>
                          ))}
                        </TableCell>
                        <TableCell>
                          {((changeable(m) && (canSell || canTransfer) && (m.canUpgrade || m.canTransfer)) || (canSell && m.canExtend)) && (
                            <div className="mb-2 flex flex-wrap gap-2">
                              {canSell && m.canExtend && (
                                <Button asChild size="sm" variant="outline">
                                  <Link href={changeHref("extend", m.id)}>
                                    <CalendarPlus aria-hidden /> Extend
                                  </Link>
                                </Button>
                              )}
                              {changeable(m) && canSell && m.canUpgrade && (
                                <Button asChild size="sm" variant="outline">
                                  <Link href={changeHref("upgrade", m.id)}>
                                    <ArrowUpCircle aria-hidden /> Upgrade
                                  </Link>
                                </Button>
                              )}
                              {changeable(m) && canTransfer && m.canTransfer && (
                                <Button asChild size="sm" variant="outline">
                                  <Link href={changeHref("transfer", m.id)}>
                                    <Repeat aria-hidden /> Transfer
                                  </Link>
                                </Button>
                              )}
                            </div>
                          )}
                          {writable && hasPermission(ctx, "members.edit") && (
                            <MembershipActions
                              gymSlug={gymSlug}
                              memberId={member.id}
                              membershipId={m.id}
                              state={m.state}
                              cancelling={!!m.cancelledAt}
                              freeze={m.freeze}
                              cancellation={m.cancellation}
                              currency={currency}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ))}

          {tab === "payments" && permissions.canSeePayments && (
            <div className="grid gap-7">
              {profile.openInvoices.length > 0 && (
                <Block title="Waiting for payment">
                  <ul className="grid gap-2">
                    {profile.openInvoices.map((inv) => {
                      const dueDate = toDateString(inv.dueDate);
                      const overdue = dueDate < today;
                      return (
                        <li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[14px] border px-4 py-3 text-sm">
                          <Link href={`${gymBase(gymSlug)}/invoices/${inv.id}`} className="font-mono font-medium underline-offset-4 hover:underline">
                            {formatInvoiceNumber(inv.number)}
                          </Link>
                          <span className="font-semibold tabular-nums">{formatMoneyFigure(inv.totalMinor - inv.amountPaidMinor, inv.currency)}</span>
                          <span className="flex-1 text-muted-foreground">due {formatDate(dueDate)}</span>
                          <StatusDot tone={overdue ? "bad" : "warn"}>{overdue ? "Overdue" : "Open"}</StatusDot>
                        </li>
                      );
                    })}
                  </ul>
                </Block>
              )}
              {profile.payments.length === 0 ? (
                <EmptyState title="No payments yet" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Date</TableHead>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profile.payments.map((p) => {
                      const s = PAYMENT_STATUS[p.status] ?? { text: p.status, tone: "neutral" as const };
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="text-xs">{formatDateTime(p.receivedAt, tz)}</TableCell>
                          <TableCell className="font-mono text-xs">{p.invoice ? formatInvoiceNumber(p.invoice.number) : "None"}</TableCell>
                          <TableCell className="text-xs">
                            {ALL_PAYMENT_METHOD_LABELS[p.method as keyof typeof ALL_PAYMENT_METHOD_LABELS] ?? p.method}
                            {p.reference && <span className="block text-muted-foreground">{p.reference}</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatMoney(p.amountMinor, p.currency)}
                            {p.refundedMinor > 0 && <span className="block text-xs text-muted-foreground">{formatMoney(p.refundedMinor, p.currency)} refunded</span>}
                          </TableCell>
                          <TableCell>
                            <StatusDot tone={s.tone}>{s.text}</StatusDot>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
          )}

          {tab === "attendance" && (
            <div className="grid gap-8">
              <div>{attendance}</div>
              <Block title="Recent check-ins">
                {profile.checkIns.length === 0 ? (
                  <EmptyState title="No check-ins yet" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>When</TableHead>
                        <TableHead>Location</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Result</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.checkIns.map((c) => {
                        const r = CHECK_IN_RESULT[c.result];
                        return (
                          <TableRow key={c.id}>
                            <TableCell className="text-xs">{formatDateTime(c.checkedInAt, tz)}</TableCell>
                            <TableCell className="text-xs">{c.location.name}</TableCell>
                            <TableCell className="text-xs">{CHECK_IN_METHOD[c.method] ?? c.method}</TableCell>
                            <TableCell>
                              <StatusDot tone={r.tone}>{r.text}</StatusDot>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </Block>
            </div>
          )}

          {tab === "notes" && permissions.canSeeNotes && (
            <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              {writable && hasPermission(ctx, "members.notes") && (
                <div>
                  <NoteForm gymSlug={gymSlug} memberId={member.id} />
                </div>
              )}
              <div className="grid content-start gap-3">
                {profile.notes.length === 0 ? (
                  <EmptyState title="No staff notes yet" />
                ) : (
                  profile.notes.map((n) => (
                    <article key={n.id} className="grid gap-1 rounded-[14px] border px-4 py-3">
                      <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                      <p className="text-xs text-muted-foreground">
                        {n.author} ({ROLE_LABELS[n.authorRole]}), {formatDateTime(n.createdAt, tz)}
                      </p>
                    </article>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "details" && (
            <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
              <Block title="Contact">
                <dl className="grid gap-3">
                  <Detail label="Phone">{member.phone}</Detail>
                  <Detail label="Email">{member.email}</Detail>
                  <Detail label="Address">{member.address}</Detail>
                  <Detail label="Date of birth">{member.dateOfBirth && `${formatDate(member.dateOfBirth)} (age ${ageOn(member.dateOfBirth, today)})`}</Detail>
                </dl>
              </Block>
              <Block title="Emergency contact">
                {member.emergencyContact?.name ? (
                  <dl className="grid gap-3">
                    <Detail label="Name">{member.emergencyContact.name}</Detail>
                    <Detail label="Phone">{member.emergencyContact.phone}</Detail>
                    <Detail label="Relation">{member.emergencyContact.relation}</Detail>
                  </dl>
                ) : (
                  <StatusDot tone="warn" className="text-sm">
                    No emergency contact on file.
                  </StatusDot>
                )}
              </Block>
              <Block title="Training and access">
                <dl className="grid gap-3">
                  <Detail label="Trainer">
                    {profile.trainers.length ? profile.trainers.map((t) => t.name).join(", ") : "None"}
                    {hasPermission(ctx, "workouts.manage") && (profile.trainers.length > 0 || hasPermission(ctx, "pt.manage")) && (
                      <Link href={available.includes("pt") ? tabHref("pt") : `${gymBase(gymSlug)}/pt/clients/${member.id}`} className="ml-2 font-semibold underline-offset-4 hover:underline">
                        {profile.trainers.length ? "PT results" : "Assign a trainer"}
                      </Link>
                    )}
                  </Detail>
                </dl>
              </Block>
            </div>
          )}
        </div>
        )}
      </section>

      {tab === "pt" && (
        <div key="pt" className="animate-page-in">
          <PtClientView ctx={ctx} gymSlug={gymSlug} memberId={member.id} variant="tab" />
        </div>
      )}

      {tab === "diet" && (
        <div key="diet" className="animate-page-in">
          <DietTab ctx={ctx} gymSlug={gymSlug} memberId={member.id} memberName={`${member.firstName} ${member.lastName}`} />
        </div>
      )}

      {tab === "overview" && ptPackages && (ptPackages.length > 0 || canSell) && (
        <section
          id="pt-packages"
          aria-labelledby="pt-title"
          className="animate-rise-in scroll-mt-24 rounded-[22px] border bg-card p-5 shadow-card sm:p-7"
          style={{ "--i": 1 } as CSSProperties}
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="pt-title" className="type-section">
                PT packages
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">Personal training sessions bought in bundles.</p>
            </div>
            {canSell && <SellPackageDialog gymSlug={gymSlug} today={today} currency={currency} taxRateBps={ctx.gym.taxRateBps} packages={ptCatalog} trainers={ptTrainers} member={{ id: member.id, name }} />}
          </div>
          <MemberPackagesList packages={ptPackages} slug={gymSlug} showInvoices={hasPermission(ctx, "payments.view")} />
        </section>
      )}

      {tab === "details" && app && (
        <MemberAppCard
          gymSlug={gymSlug}
          memberId={member.id}
          firstName={member.firstName}
          status={app.account?.status ?? null}
          lastLogin={app.account?.lastLoginAt ? formatDateTime(app.account.lastLoginAt, tz) : null}
          pendingInvite={app.invite ? { channel: app.invite.channel, expires: formatDateTime(app.invite.expiresAt, tz) } : null}
          hasEmail={!!member.email}
          hasPhone={!!member.phone}
          canManage={writable && hasPermission(ctx, "members.editContact")}
          autoWhatsApp={app.autoWhatsApp}
        />
      )}
      {tab === "details" && whatsapp && (
        <WhatsAppCard
          gymSlug={gymSlug}
          memberId={member.id}
          optIn={whatsapp.consent.whatsappOptIn && !whatsapp.consent.whatsappOptOutAt}
          optOutNote={
            whatsapp.consent.whatsappOptOutAt
              ? `${whatsapp.consent.whatsappOptOutSource === "STOP_REPLY" ? "Replied STOP" : "Switched off"} on ${formatDateTime(whatsapp.consent.whatsappOptOutAt, tz)}.`
              : null
          }
          messages={whatsapp.messages.map((m) => ({ id: m.id, label: m.label, body: m.body, status: m.status, reason: m.reason, when: formatDateTime(m.sentAt ?? m.createdAt, tz) }))}
          canEdit={writable && hasPermission(ctx, "members.edit")}
        />
      )}
    </div>
    </EnrollmentWatch>
  );
}
