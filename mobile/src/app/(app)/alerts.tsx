import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { InitialsAvatar, SectionHeading } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { FormError, LIFT, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dayLabel, endsIn, localDay, money, time } from "@/lib/format";
import { TOPICS, type Topic } from "@/lib/palette";
import { useStaffAlerts } from "@/lib/staff-queries";

/** What needs attention: memberships about to end, unpaid invoices, and classes that are full. */
export default function AlertsTab() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffAlerts();
  const a = q.data;
  const today = localDay(new Date().toISOString(), tz);
  const openMember = (memberId: string) => router.push({ pathname: "/members/[memberId]", params: { memberId } });

  return (
    <Screen title="Alerts" onRefresh={() => q.refetch()} overlap>
      {q.isPending ? (
        <>
          <View className="flex-row gap-2.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[76px] flex-1 rounded-2xl" />
            ))}
          </View>
          <Skeleton className="h-40 w-full rounded-2xl" />
        </>
      ) : !a ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          <View className="flex-row gap-2.5">
            <Count topic="expiring" value={a.expiring.length} label="ending this week" />
            {a.overdue ? <Count topic="dues" value={a.overdue.length} label="overdue payments" /> : null}
            <Count topic="visits" value={a.fullClasses.length} label="full classes" />
          </View>

          <Group icon="hourglass" topic="expiring" title="Memberships ending in 7 days" count={a.expiring.length} empty="No memberships ending this week.">
            {a.expiring.map((e) => {
              const when = endsIn(diffDays(today, e.endDate));
              return (
                <Row
                  key={`${e.memberId}-${e.endDate}`}
                  label={`${e.name}, ${e.plan}, ends ${date(e.endDate)}`}
                  hint="Opens the member to renew"
                  onPress={() => openMember(e.memberId)}
                  left={<InitialsAvatar name={e.name} size={40} />}
                  title={e.name}
                  subtitle={`${e.plan} · ends ${date(e.endDate)}`}
                  right={<StatusChip label={when} tone="amber" />}
                />
              );
            })}
          </Group>
          {a.overdue ? (
            <Group icon="wallet" topic="dues" title="Overdue payments" count={a.overdue.length} empty="Nothing overdue.">
              {a.overdue.map((i) => (
                <Row
                  key={i.invoiceId}
                  label={`${i.memberName}, ${i.number}, ${money(i.outstandingMinor, a.currency)}, due ${date(i.dueDate)}, overdue`}
                  onPress={() => openMember(i.memberId)}
                  title={i.memberName}
                  subtitle={`${i.number} · ${money(i.outstandingMinor, a.currency)} · due ${date(i.dueDate)}`}
                  right={<StatusChip label="Overdue" tone="red" />}
                />
              ))}
            </Group>
          ) : null}
          <Group icon="people" topic="visits" title="Full classes this week" count={a.fullClasses.length} empty="No full classes.">
            {a.fullClasses.map((c) => {
              const sub = `${dayLabel(c.startsAt, tz)} ${time(c.startsAt, tz)} · ${c.capacity} booked${c.waitlisted ? ` · ${c.waitlisted} waiting` : ""}`;
              return (
                <Row
                  key={c.sessionId}
                  label={`${c.className}, ${sub}`}
                  onPress={() => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: c.sessionId } })}
                  left={<View style={{ width: 8, height: 40, borderRadius: 4, backgroundColor: TOPICS.visits.solid }} />}
                  title={c.className}
                  subtitle={sub}
                />
              );
            })}
          </Group>
        </>
      )}
    </Screen>
  );
}

function Count({ topic, value, label }: { topic: Topic; value: number; label: string }) {
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} style={[LIFT, { backgroundColor: TOPICS[topic].tint, shadowOpacity: 0.08 }]} className="flex-1 gap-1 rounded-2xl p-3">
      <Text className="text-2xl font-bold text-zinc-900">{value}</Text>
      <Text className="text-xs font-medium text-zinc-700">{label}</Text>
    </View>
  );
}

function Group({ icon, topic, title, count, empty, children }: { icon: "hourglass" | "wallet" | "people"; topic: Topic; title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <View className="gap-2.5">
      <SectionHeading icon={icon} topic={topic} title={title} right={<StatusChip label={String(count)} tone={count ? "amber" : "zinc"} />} />
      <View className="overflow-hidden rounded-2xl bg-white px-3.5">
        {count === 0 ? <Text className="py-4 text-base text-zinc-500">{empty}</Text> : children}
      </View>
    </View>
  );
}

function Row({ label, hint, onPress, left, title, subtitle, right }: { label: string; hint?: string; onPress: () => void; left?: ReactNode; title: string; subtitle: string; right?: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} className="min-h-16 flex-row items-center gap-3 border-b border-zinc-100 py-3 active:opacity-70">
      {left}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text numberOfLines={1} className="text-[15px] font-bold text-zinc-900">
          {title}
        </Text>
        <Text numberOfLines={2} className="text-[13px] text-zinc-600">
          {subtitle}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}
