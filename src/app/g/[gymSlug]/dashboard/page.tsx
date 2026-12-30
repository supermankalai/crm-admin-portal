import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { AutoRefresh } from "@/components/desk/auto-refresh";
import { CallCard } from "@/components/desk/call-card";
import { ClassesCard } from "@/components/desk/classes-card";
import { DoorCard } from "@/components/desk/door-card";
import { FigureCard } from "@/components/desk/figure-card";
import { GrowthCard } from "@/components/desk/growth-card";
import { DeskHero, type HeroFigure } from "@/components/desk/hero";
import { PendingCard } from "@/components/desk/pending-card";
import { addDays, diffDays, fromDateString } from "@/domain/dates";
import { buildStories, greetingFor, hourlyProfile, monthName, usualLine, weekdayName, type Tone } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { duesSummary } from "@/server/services/billing/dues";
import { getDashboard } from "@/server/services/dashboard";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Desk" };

export default async function DeskPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "dashboard.view")) return <AccessDenied what="the Desk" />;
  const d = await getDashboard(ctx);
  // What members still owe: for staff who can see payments (front desk collects it).
  const dues = hasPermission(ctx, "payments.view") ? await duesSummary(ctx) : null;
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

  // ── Month so far ──
  const thisMonth = monthName(d.today);
  const lastMonth = monthName(addDays(`${d.today.slice(0, 8)}01`, -1));
  let month: { note: string; tone: Tone } | null = null;
  if (d.monthSoFar) {
    const { net, lastMonthSameSpan: prev } = d.monthSoFar;
    const diff = net - prev;
    month =
      prev <= 0
        ? { note: `Payments less refunds since 1 ${thisMonth}`, tone: "muted" }
        : diff > 0
          ? { note: `${formatMoneyWhole(diff, currency)} ahead of ${lastMonth} by this date`, tone: "good" }
          : diff < 0
            ? { note: `${formatMoneyWhole(-diff, currency)} behind ${lastMonth} by this date`, tone: "muted" }
            : { note: `Level with ${lastMonth} by this date`, tone: "muted" };
  }

  return (
    <>
      <AutoRefresh />
      <DeskHero
        dateLabel={`${weekday}, ${fromDateString(d.today).getUTCDate()} ${thisMonth}`}
        greeting={`${greetingFor(d.nowHour)}, ${firstName}`}
        updatedAt={new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(now)}
        figures={figures}
        night={d.nowHour < 5 || d.nowHour > 17}
        hours={{ hours: profile.hours, nowHour: d.nowHour, weekday, hasUsual: profile.hasUsual }}
      />

      <div className="mt-6 grid gap-6 md:grid-cols-2 xl:grid-cols-12 xl:grid-rows-[auto_1fr]">
        <DoorCard
          rows={d.atTheDoor}
          base={base}
          gymSlug={ctx.gym.slug}
          timeZone={tz}
          currency={currency}
          canSell={hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId}
          index={1}
          className="flex flex-col xl:col-span-5"
        />
        <ClassesCard sessions={d.classesToday} base={base} timeZone={tz} now={now} ownOnly={d.ownClassesOnly} index={2} className="flex flex-col xl:col-span-4" />
        {/* On wide screens this column runs beside both rows, so a long call list never leaves holes on the left. */}
        <div className="grid content-start gap-6 md:col-span-2 md:grid-cols-2 md:grid-rows-[auto_1fr] md:items-start xl:col-span-3 xl:row-span-2 xl:grid-cols-1 xl:grid-rows-none xl:self-start">
          <CallCard rows={d.toCall} today={d.today} base={base} currency={currency} index={3} className="md:row-span-2 xl:row-span-1" />
          {dues && <PendingCard totals={dues.totals} top={dues.top} href={`${base}/payments/pending`} currency={currency} index={4} />}
          {d.monthSoFar && month && (
            <FigureCard id="desk-month" title={`${thisMonth} so far`} value={d.monthSoFar.net} currency={currency} note={month.note} tone={month.tone} index={4} />
          )}
          <FigureCard
            id="desk-joined"
            title={`New members in ${thisMonth}`}
            value={d.newThisMonth}
            note={`${d.activeMembers.toLocaleString("en-IN")} active members in all`}
            index={5}
          />
        </div>
        <GrowthCard stories={stories} defaultKey={defaultKey} currency={currency} index={6} className="md:col-span-2 xl:col-span-9 xl:self-start" />
      </div>
    </>
  );
}
