import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { AutoRefresh } from "@/components/desk/auto-refresh";
import { CallCard } from "@/components/desk/call-card";
import { ClassesCard } from "@/components/desk/classes-card";
import { DoorCard } from "@/components/desk/door-card";
import { GrowthCard } from "@/components/desk/growth-card";
import { DeskHero, type HeroFigure, type HeroJoins } from "@/components/desk/hero";
import { PendingCard } from "@/components/desk/pending-card";
import { ProfitCard } from "@/components/desk/profit-card";
import { RevenueCard } from "@/components/desk/revenue-card";
import { addDays, diffDays, fromDateString } from "@/domain/dates";
import { buildStories, greetingFor, hourlyProfile, joinsLine, monthName, usualLine, weekOfMonth, weekdayName } from "@/domain/desk";
import { gymBase } from "@/lib/gym-url";
import { duesSummary } from "@/server/services/billing/dues";
import { getDashboard } from "@/server/services/dashboard";
import { getRevenueCard } from "@/server/services/desk-revenue";
import { profitSnapshot } from "@/server/services/expenses/profit";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Desk" };

export default async function DeskPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "dashboard.view")) return <AccessDenied what="the Desk" />;
  const d = await getDashboard(ctx);
  // What members still owe: for staff who can see payments (front desk collects it).
  const dues = hasPermission(ctx, "payments.view") ? await duesSummary(ctx) : null;
  // This month against last (owners and managers); it replaced the old "month so far" figure.
  const revenueCard = await getRevenueCard(ctx);
  // Profit this month and last, bills due (owners and managers who can see money).
  const profit = hasPermission(ctx, "expenses.manage") && hasPermission(ctx, "dashboard.financials") ? await profitSnapshot(ctx) : null;
  const tz = ctx.gym.timezone;
  const currency = ctx.gym.currency;
  const base = gymBase(ctx.gym.slug);
  const now = new Date().getTime(); // server component: once per request

  // ── Hero ──
  const weekday = weekdayName(d.today);
  const profile = hourlyProfile(d.hourlyRows, d.today, d.nowHour, d.nowMinute);
  const usual = usualLine(profile.todaySoFar, profile.usualSoFar, profile.hasUsual, weekday);
  const endingSoon = d.expiring.filter((e) => diffDays(d.today, e.endDate) <= 3).length;
  const figures: HeroFigure[] = [
    { label: "Check-ins today", value: d.checkInsToday, note: usual.text, tone: usual.tone },
    d.revenue
      ? {
          label: "Collected today",
          value: d.revenue.today,
          currency,
          note: d.paymentsToday ? `${d.paymentsToday} ${d.paymentsToday === 1 ? "payment" : "payments"}, less any refunds` : "No payments yet today",
          tone: "muted",
        }
      : d.myClients !== null
        ? { label: "My clients", value: d.myClients, note: "Assigned to you", tone: "muted" }
        : { label: "Active members", value: d.activeMembers, note: "With a plan covering today", tone: "muted" },
    {
      label: "Ending this week",
      value: d.expiring.length,
      note: d.expiring.length === 0 ? "No renewals due this week" : endingSoon ? `${endingSoon} in the next 3 days` : "None in the next 3 days",
      tone: endingSoon ? "warn" : "muted",
      link: d.expiring.length && hasPermission(ctx, "members.view") ? { href: `${base}/members?status=ending`, label: "See who" } : undefined,
    },
  ];
  const firstName = ctx.user.name.split(" ")[0];

  // ── Growth ──
  const { stories, defaultKey } = buildStories({
    months: d.growth.map((g) => g.month),
    activeMembers: d.growth.map((g) => g.activeMembers),
    revenue: d.revenue ? d.revenue.trend.map((t) => t.netMinor) : null,
    visits: d.visitsByMonth,
  });

  // ── New members this month (in the hero) ──
  const thisMonth = monthName(d.today);
  const firstOfMonth = `${d.today.slice(0, 8)}01`;
  const joins: HeroJoins = {
    month: thisMonth,
    days: diffDays(firstOfMonth, `${addDays(firstOfMonth, 40).slice(0, 8)}01`), // first of next month minus first of this one
    value: d.newThisMonth,
    weeks: d.newByWeek,
    currentWeek: weekOfMonth(d.today),
    note: joinsLine(d.newThisMonth, d.newLastMonthSoFar, monthName(addDays(firstOfMonth, -1))),
    active: d.activeMembers,
  };

  return (
    <>
      <AutoRefresh />
      <DeskHero
        dateLabel={`${weekday}, ${fromDateString(d.today).getUTCDate()} ${thisMonth}`}
        greeting={`${greetingFor(d.nowHour)}, ${firstName}`}
        updatedAt={new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(now)}
        figures={figures}
        joins={joins}
        hours={{ hours: profile.hours, nowHour: d.nowHour, weekday, hasUsual: profile.hasUsual }}
      />

      {/* Revenue across the full width first; today's lists below it in one row, then growth and
          pending payments. Staff who can't see money start at today's lists. */}
      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        {revenueCard && (
          <RevenueCard
            data={revenueCard}
            currency={currency}
            pending={dues ? { amountMinor: dues.totals.pendingMinor, members: dues.totals.members, href: `${base}/payments/pending` } : null}
            index={1}
            className="xl:col-span-12"
          />
        )}
        <div className="grid gap-6 md:grid-cols-2 xl:col-span-12 xl:grid-cols-3">
          <DoorCard
            rows={d.atTheDoor}
            base={base}
            gymSlug={ctx.gym.slug}
            timeZone={tz}
            currency={currency}
            canSell={hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId}
            seeAll={hasPermission(ctx, "checkin.perform") ? { href: `${base}/check-ins`, count: d.checkInsToday } : null}
            index={2}
            className="flex flex-col"
          />
          <ClassesCard sessions={d.classesToday} base={base} timeZone={tz} now={now} ownOnly={d.ownClassesOnly} index={3} className="flex flex-col" />
          <CallCard rows={d.toCall} today={d.today} base={base} currency={currency} index={4} className="flex flex-col md:col-span-2 xl:col-span-1" />
        </div>
        <GrowthCard stories={stories} defaultKey={defaultKey} currency={currency} index={5} className={dues ? "xl:col-span-8" : "xl:col-span-12"} />
        {dues && <PendingCard totals={dues.totals} top={dues.top} href={`${base}/payments/pending`} currency={currency} index={6} className="xl:col-span-4" />}
        {profit && <ProfitCard data={profit} currency={currency} base={base} index={7} className="xl:col-span-12" />}
      </div>
    </>
  );
}
