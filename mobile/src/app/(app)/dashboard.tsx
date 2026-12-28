import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { diffDays, localTime } from "@fitcrm/shared/domain/dates";
import { greetingFor } from "@fitcrm/shared/domain/desk";
import { BandButton, BandPill, BandText } from "@/components/band-header";
import { InitialsAvatar, SectionHeading, StatTile, TileRow } from "@/components/blocks";
import { FollowUpsCard } from "@/components/follow-ups/dashboard-card";
import { Screen } from "@/components/screen";
import { Card, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { endsIn, time, wholeMoney } from "@/lib/format";
import { firstName } from "@/lib/home";
import { useUnreadCount } from "@/lib/inbox-queries";
import { TONES, withAlpha } from "@/lib/palette";
import { bookingText } from "@/lib/staff";
import { useStaffDashboard } from "@/lib/staff-queries";
import { routesFor } from "@/nav/tabs";
import { openInMore } from "@/nav/more-links";

type Dashboard = NonNullable<ReturnType<typeof useStaffDashboard>["data"]>;

/** Today at a glance for owners, managers and the front desk. Money shows only for roles allowed to see it. */
export default function DashboardTab() {
  const router = useRouter();
  const { gym, user } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffDashboard();
  const unread = useUnreadCount();
  const d = q.data;
  const hello = greetingFor(Number(localTime(new Date(), tz).slice(0, 2)));
  const name = firstName(user?.name);
  // The front desk has no Alerts tab: their expiring numbers are just for reading.
  const toAlerts = routesFor(gym?.role, gym).includes("alerts") ? () => router.push("/alerts") : undefined;

  return (
    <Screen
      title={name ? `${hello}, ${name}` : hello}
      onRefresh={() => q.refetch()}
      overlap
      right={<BandButton icon="notifications-outline" label={unread ? `Notifications, ${unread} unread` : "Notifications"} count={unread} onPress={() => openInMore(router, "/more/notifications")} />}
      hero={d ? <Hero d={d} /> : null}
    >
      {q.isPending ? (
        <View className="gap-3">
          <Skeleton className="h-24 w-full rounded-[20px]" />
          <View className="flex-row gap-3">
            <Skeleton className="h-32 flex-1 rounded-[18px]" />
            <Skeleton className="h-32 flex-1 rounded-[18px]" />
          </View>
        </View>
      ) : !d ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          {d.followUps ? <FollowUpsCard data={d.followUps} /> : null}
          <Tiles d={d} toAlerts={toAlerts} />

          <SectionHeading icon="barbell" topic="members" title="Today's classes" action={d.todaysClasses.length ? { label: "See all", onPress: () => router.push("/classes") } : undefined} />
          {d.todaysClasses.length === 0 ? (
            <Card>
              <Text className="text-base text-zinc-500">No classes today.</Text>
            </Card>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4" contentContainerClassName="gap-2.5 px-4">
              {d.todaysClasses.map((c) => {
                const cancelled = c.status === "CANCELLED";
                const full = c.booked >= c.capacity;
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.className} at ${time(c.startsAt, tz)} with ${c.trainer}, ${bookingText(c)}${cancelled ? ", cancelled" : ""}`}
                    onPress={() => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: c.id } })}
                    style={{ backgroundColor: withAlpha(c.classColor, cancelled ? 0.08 : 0.16) }}
                    className="w-[156px] gap-1.5 rounded-[18px] p-3 active:opacity-80"
                  >
                    <View className="flex-row items-center justify-between gap-1.5">
                      <Text className="text-[17px] font-bold text-zinc-900">{time(c.startsAt, tz)}</Text>
                      {cancelled || full ? (
                        <View className="rounded-full bg-white px-2 py-0.5">
                          <Text className="text-[11px] font-bold text-zinc-700">{cancelled ? "Cancelled" : "Full"}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text numberOfLines={1} className={`text-[15px] font-medium text-zinc-900 ${cancelled ? "line-through" : ""}`}>
                      {c.className}
                    </Text>
                    <Text numberOfLines={1} className="text-[13px] text-zinc-700">
                      {c.trainer} · {bookingText(c)}
                    </Text>
                    <View className="h-[5px] overflow-hidden rounded-full bg-white">
                      <View style={{ width: `${Math.min(100, Math.round((c.booked / Math.max(1, c.capacity)) * 100))}%`, backgroundColor: c.classColor }} className="h-full" />
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {d.expiring.length ? (
            <>
              <SectionHeading icon="hourglass" topic="expiring" title="Expiring soon" action={toAlerts ? { label: "See all", onPress: toAlerts } : undefined} />
              <View className="rounded-[18px] bg-white px-3.5 py-0.5">
                {d.expiring.slice(0, 5).map((e, i) => {
                  const when = endsIn(diffDays(d.today, e.endDate));
                  return (
                    <Pressable
                      key={`${e.memberId}-${e.endDate}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${e.name}, ${e.plan}, ends ${when.toLowerCase()}`}
                      onPress={() => router.push({ pathname: "/members/[memberId]", params: { memberId: e.memberId } })}
                      className={`min-h-16 flex-row items-center gap-3 py-3 active:opacity-70 ${i > 0 ? "border-t border-zinc-100" : ""}`}
                    >
                      <InitialsAvatar name={e.name} size={40} />
                      <View className="min-w-0 flex-1">
                        <Text numberOfLines={1} className="text-[15px] font-medium text-zinc-900">
                          {e.name}
                        </Text>
                        <Text numberOfLines={1} className="text-[13px] text-zinc-600">
                          {e.plan}
                        </Text>
                      </View>
                      <View style={{ backgroundColor: TONES.amber.bg }} className="rounded-full px-2.5 py-1">
                        <Text style={{ color: TONES.amber.fg }} className="text-xs font-bold">
                          {when}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** The big number on the band: money collected for roles that see money, check-ins otherwise. */
function Hero({ d }: { d: Dashboard }) {
  const label = d.revenue ? "Collected today" : "Check-ins today";
  const value = d.revenue ? wholeMoney(d.revenue.todayMinor, d.currency) : String(d.checkInsToday);
  return (
    <View className="gap-3.5">
      <View accessible accessibilityLabel={`${label}, ${value}`}>
        <BandText faint className="text-sm">
          {label}
        </BandText>
        <BandText className="text-[40px] font-bold leading-[48px]">{value}</BandText>
      </View>
      <BandPill>{d.revenue ? `This month ${wholeMoney(d.revenue.monthMinor, d.currency)}` : `${d.activeMembers} active members`}</BandPill>
    </View>
  );
}

function Tiles({ d, toAlerts }: { d: Dashboard; toAlerts?: () => void }) {
  const expiring = <StatTile icon="hourglass" topic="expiring" value={String(d.expiring.length)} label="Expiring in 7 days" onPress={toAlerts} />;
  // Dues come to anyone allowed to see payments, with or without the money totals.
  const dues = d.overdue ? (
    <StatTile icon="wallet" topic="dues" value={String(d.overdue.count)} label="Dues pending" sub={d.overdue.count ? `${wholeMoney(d.overdue.totalMinor, d.currency)} due` : undefined} onPress={toAlerts} />
  ) : null;
  if (!d.revenue) {
    // Check-ins and active members are on the band already.
    return (
      <View className="gap-3">
        <TileRow>
          <StatTile icon="person-add" topic="members" value={String(d.newThisMonth)} label="New this month" />
          {expiring}
        </TileRow>
        {dues ? (
          <TileRow>
            {dues}
            <View className="flex-1" />
          </TileRow>
        ) : null}
      </View>
    );
  }
  return (
    <View className="gap-3">
      <TileRow>
        <StatTile icon="log-in" topic="checkins" value={String(d.checkInsToday)} label="Check-ins today" />
        <StatTile icon="people" topic="members" value={String(d.activeMembers)} label="Active members" sub={d.newThisMonth ? `+${d.newThisMonth} this month` : undefined} />
      </TileRow>
      <TileRow>
        {expiring}
        {dues ?? <View className="flex-1" />}
      </TileRow>
    </View>
  );
}
