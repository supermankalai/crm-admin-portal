import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { diffDays, localDate, localTime } from "@fitcrm/shared/domain/dates";
import { greetingFor } from "@fitcrm/shared/domain/desk";
import { BandButton } from "@/components/band-header";
import { InitialsAvatar, Section, StatGrid, type StatCell } from "@/components/blocks";
import { ProfitCard } from "@/components/expenses/profit-card";
import { FollowUpsCard } from "@/components/follow-ups/dashboard-card";
import { CountUp, Entrance } from "@/components/motion";
import { Well } from "@/components/neu";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayMonth, endsIn, time, wholeMoney } from "@/lib/format";
import { firstName } from "@/lib/home";
import { useUnreadCount } from "@/lib/inbox-queries";
import { bookingText, can } from "@/lib/staff";
import { useProfit } from "@/lib/expense-queries";
import { useStaffDashboard } from "@/lib/staff-queries";
import { routesFor } from "@/nav/tabs";
import { openInMore } from "@/nav/more-links";

type Dashboard = NonNullable<ReturnType<typeof useStaffDashboard>["data"]>;

/** How many of today's classes the dashboard lists; "See all" opens the rest. */
const CLASSES_SHOWN = 4;

/** Today at a glance for owners, managers and the front desk. Money shows only for roles allowed to see it. */
export default function DashboardTab() {
  const router = useRouter();
  const { gym, user } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffDashboard();
  // Owners and managers who see money: this month's profit, from Expenses.
  const perms = gym?.permissions ?? [];
  const seesProfit = can(perms, "expenses.manage") && can(perms, "dashboard.financials");
  const profit = useProfit(seesProfit);
  const unread = useUnreadCount();
  const d = q.data;
  const now = new Date();
  const hello = greetingFor(Number(localTime(now, tz).slice(0, 2)));
  const name = firstName(user?.name);
  // The front desk has no Alerts tab: their expiring numbers are just for reading.
  const toAlerts = routesFor(gym?.role, gym).includes("alerts") ? () => router.push("/alerts") : undefined;

  return (
    <Screen
      neu
      title={name ? `${hello}, ${name}` : hello}
      kicker={dayMonth(localDate(now, tz))}
      onRefresh={() => Promise.all([q.refetch(), seesProfit ? profit.refetch() : null])}
      right={<BandButton icon="notifications-outline" label={unread ? `Notifications, ${unread} unread` : "Notifications"} count={unread} onPress={() => openInMore(router, "/more/notifications")} />}
    >
      {q.isPending ? (
        <View className="gap-3">
          <Skeleton className="h-40 w-full rounded-[22px]" />
          <Skeleton className="h-48 w-full rounded-[22px]" />
        </View>
      ) : !d ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          <Entrance index={0} playKey="dash">
            <Hero d={d} />
          </Entrance>
          {profit.data ? (
            <Entrance index={1} playKey="dash">
              <ProfitCard p={profit.data} />
            </Entrance>
          ) : null}
          {d.followUps ? (
            <Entrance index={1} playKey="dash">
              <FollowUpsCard data={d.followUps} />
            </Entrance>
          ) : null}
          {d.atTheDoor ? (
            <Entrance index={2} playKey="dash">
              <AtTheDoor d={d} tz={tz} onOpen={(id) => router.push({ pathname: "/members/[memberId]", params: { memberId: id } })} onSeeAll={() => router.push("/members/check-ins")} />
            </Entrance>
          ) : null}
          <Entrance index={3} playKey="dash">
            <Tiles d={d} toAlerts={toAlerts} toDues={() => router.push("/members/dues")} />
          </Entrance>
          <Entrance index={4} playKey="dash">
            <TodaysClasses d={d} tz={tz} onOpen={(id) => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: id } })} onSeeAll={() => router.push("/classes")} />
          </Entrance>
          {d.expiring.length ? (
            <Entrance index={5} playKey="dash">
              <Section title="Expiring soon" action={toAlerts ? { label: "See all", onPress: toAlerts } : undefined}>
                {d.expiring.slice(0, 5).map((e) => {
                  const when = endsIn(diffDays(d.today, e.endDate));
                  return (
                    <Pressable
                      key={`${e.memberId}-${e.endDate}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${e.name}, ${e.plan}, ends ${when.toLowerCase()}`}
                      onPress={() => router.push({ pathname: "/members/[memberId]", params: { memberId: e.memberId } })}
                      className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-subtle"
                    >
                      <InitialsAvatar name={e.name} size={40} />
                      <View className="min-w-0 flex-1">
                        <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
                          {e.name}
                        </Text>
                        <Text numberOfLines={1} className="text-[13px] text-muted">
                          {e.plan}
                        </Text>
                      </View>
                      <StatusChip label={when} tone="amber" />
                    </Pressable>
                  );
                })}
              </Section>
            </Entrance>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** The one big number: money collected for roles that see money, check-ins otherwise. */
function Hero({ d }: { d: Dashboard }) {
  const { fill, mark } = useBrand();
  const card = useCardStyle();
  const label = d.revenue ? "Collected today" : "Check-ins today";
  const value = d.revenue ? wholeMoney(d.revenue.todayMinor, d.currency) : String(d.checkInsToday);
  const share = d.revenue && d.revenue.monthMinor > 0 ? Math.min(100, Math.round((d.revenue.todayMinor / d.revenue.monthMinor) * 100)) : null;
  return (
    <View testID="dash-hero" className="gap-4 rounded-[26px] bg-card p-5" style={card}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: fill }} />
          <Text className="text-sm font-semibold text-muted">{label}</Text>
        </View>
        <Well className="rounded-full px-3 py-1">
          <Text className="text-[13px] font-semibold tabular-nums text-ink">{d.revenue ? `This month ${wholeMoney(d.revenue.monthMinor, d.currency)}` : `${d.activeMembers} active members`}</Text>
        </Well>
      </View>
      <View accessible accessibilityLabel={`${label}, ${value}`}>
        {d.revenue ? (
          <CountUp
            value={d.revenue.todayMinor}
            // Whole rupees while counting; the exact amount (paise too) once it lands.
            format={(n) => wholeMoney(n === d.revenue?.todayMinor ? n : Math.round(n / 100) * 100, d.currency)}
            playKey="dash-collected"
            className="text-[48px] font-extrabold leading-[52px] tracking-[-0.96px] tabular-nums text-ink"
          />
        ) : (
          <CountUp value={d.checkInsToday} format={(n) => String(Math.round(n))} playKey="dash-checkins" className="text-[48px] font-extrabold leading-[52px] tracking-[-0.96px] tabular-nums text-ink" />
        )}
      </View>
      {share !== null ? (
        <View className="gap-2">
          <Well testID="month-bar" className="h-2 overflow-hidden rounded-full">
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: `${share}%`, backgroundColor: mark }} className="h-full rounded-full" />
          </Well>
          <Text className="text-[13px] text-muted">{`Today is ${share}% of this month so far`}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Tiles({ d, toAlerts, toDues }: { d: Dashboard; toAlerts?: () => void; toDues: () => void }) {
  const soonest = d.expiring[0] ? endsIn(diffDays(d.today, d.expiring[0].endDate)).toLowerCase() : null;
  const expiring: StatCell = { icon: "hourglass-outline", value: String(d.expiring.length), label: "Expiring in 7 days", sub: soonest ? `Soonest ${soonest}` : undefined, subTone: "warn", onPress: toAlerts };
  // Dues come to anyone allowed to see payments, with or without the money totals.
  const dues: StatCell | null = d.overdue
    ? { icon: "wallet-outline", value: String(d.overdue.count), label: "Dues pending", sub: d.overdue.count ? `${wholeMoney(d.overdue.totalMinor, d.currency)} due` : undefined, subTone: "bad", onPress: toDues }
    : null;
  if (!d.revenue) {
    // Check-ins and active members are in the hero already.
    return <StatGrid cells={[{ icon: "person-add-outline", value: String(d.newThisMonth), label: "New this month" }, expiring, ...(dues ? [dues] : [])]} />;
  }
  return (
    <StatGrid
      cells={[
        { icon: "log-in-outline", value: String(d.checkInsToday), label: "Check-ins today" },
        { icon: "people-outline", value: String(d.activeMembers), label: "Active members", sub: d.newThisMonth ? `+${d.newThisMonth} this month` : undefined, subTone: "good" },
        expiring,
        ...(dues ? [dues] : []),
      ]}
    />
  );
}

/** Today's latest arrivals (one per member), each with the one thing worth saying at the counter. */
function AtTheDoor({ d, tz, onOpen, onSeeAll }: { d: Dashboard; tz: string; onOpen: (memberId: string) => void; onSeeAll: () => void }) {
  const rows = d.atTheDoor ?? [];
  return (
    <Section title="At the door" action={{ label: "See all", onPress: onSeeAll }}>
      {rows.length === 0 ? (
        <View className="p-4">
          <Text className="text-base text-muted">Nobody has checked in yet today.</Text>
        </View>
      ) : (
        rows.map((r) => (
          <Pressable
            key={r.memberId}
            accessibilityRole="button"
            accessibilityLabel={`${r.name}, checked in at ${time(r.at, tz)}, ${r.note.text}`}
            onPress={() => onOpen(r.memberId)}
            className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-subtle"
          >
            <InitialsAvatar name={r.name} size={40} />
            <View className="min-w-0 flex-1">
              <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
                {r.name}
              </Text>
              <Text numberOfLines={1} className={`text-[13px] ${r.note.tone === "warn" ? "font-semibold text-warn" : "text-muted"}`}>
                {r.note.text}
              </Text>
            </View>
            <Text className="text-[13px] tabular-nums text-muted">{time(r.at, tz)}</Text>
          </Pressable>
        ))
      )}
    </Section>
  );
}

/** Today's classes as rows; the class colour is a small dot beside the name, the booking bar is the gym's. */
function TodaysClasses({ d, tz, onOpen, onSeeAll }: { d: Dashboard; tz: string; onOpen: (id: string) => void; onSeeAll: () => void }) {
  const { mark } = useBrand();
  const action = d.todaysClasses.length ? { label: "See all", onPress: onSeeAll } : undefined;
  if (d.todaysClasses.length === 0) {
    return (
      <Section title="Today's classes" action={action}>
        <View className="p-4">
          <Text className="text-base text-muted">No classes today.</Text>
        </View>
      </Section>
    );
  }
  return (
    <Section title="Today's classes" action={action}>
      {d.todaysClasses.slice(0, CLASSES_SHOWN).map((c) => {
        const cancelled = c.status === "CANCELLED";
        const full = c.booked >= c.capacity;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${c.className} at ${time(c.startsAt, tz)} with ${c.trainer}, ${bookingText(c)}${cancelled ? ", cancelled" : ""}`}
            onPress={() => onOpen(c.id)}
            className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-subtle"
          >
            <Well testID="class-time" className="w-[76px] items-center rounded-xl py-2">
              <Text className="text-[14px] font-bold tabular-nums text-ink">{time(c.startsAt, tz)}</Text>
            </Well>
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row items-center gap-2">
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.classColor }} />
                <Text numberOfLines={1} className={`shrink text-[15px] font-semibold text-ink ${cancelled ? "line-through" : ""}`}>
                  {c.className}
                </Text>
              </View>
              <Text numberOfLines={1} className="text-[13px] text-muted">
                {c.trainer} · {bookingText(c)}
              </Text>
              {cancelled ? null : (
                <Well className="h-1.5 overflow-hidden rounded-full">
                  <View style={{ width: `${Math.min(100, Math.round((c.booked / Math.max(1, c.capacity)) * 100))}%`, backgroundColor: mark }} className="h-full rounded-full" />
                </Well>
              )}
            </View>
            {cancelled || full ? <StatusChip label={cancelled ? "Cancelled" : "Full"} tone={cancelled ? "zinc" : "amber"} /> : null}
          </Pressable>
        );
      })}
    </Section>
  );
}
