import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { IconSquare, InitialsAvatar, Section, Stat, StatStrip } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { FreezeRequestRow } from "@/components/freeze-request-row";
import { FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dayLabel, endsIn, localDay, money, time } from "@/lib/format";
import { useStaffAlerts } from "@/lib/staff-queries";

/** What needs attention: freeze requests to answer, memberships about to end, unpaid invoices, and classes that are full. */
export default function AlertsTab() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffAlerts();
  const a = q.data;
  const today = localDay(new Date().toISOString(), tz);
  const openMember = (memberId: string) => router.push({ pathname: "/members/[memberId]", params: { memberId } });

  return (
    <Screen title="Alerts" onRefresh={() => q.refetch()}>
      {q.isPending ? (
        <>
          <Skeleton className="h-[76px] w-full rounded-[22px]" />
          <Skeleton className="h-40 w-full rounded-[22px]" />
        </>
      ) : !a ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          <StatStrip>
            <Stat value={String(a.expiring.length)} label="ending this week" />
            {a.overdue ? <Stat value={String(a.overdue.length)} label="overdue payments" divider /> : null}
            <Stat value={String(a.fullClasses.length)} label="full classes" />
          </StatStrip>

          {a.freezeRequests ? (
            <Group title="Freeze requests" count={a.freezeRequests.length} empty="No freeze requests waiting.">
              {a.freezeRequests.map((r, i) => (
                <FreezeRequestRow key={r.id} r={r} today={today} first={i === 0} />
              ))}
            </Group>
          ) : null}

          <Group title="Memberships ending in 7 days" count={a.expiring.length} empty="No memberships ending this week.">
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
            <Group title="Overdue payments" count={a.overdue.length} empty="Nothing overdue.">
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
          <Group title="Full classes this week" count={a.fullClasses.length} empty="No full classes.">
            {a.fullClasses.map((c) => {
              const sub = `${dayLabel(c.startsAt, tz)} ${time(c.startsAt, tz)} · ${c.capacity} booked${c.waitlisted ? ` · ${c.waitlisted} waiting` : ""}`;
              return (
                <Row
                  key={c.sessionId}
                  label={`${c.className}, ${sub}`}
                  onPress={() => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: c.sessionId } })}
                  left={<IconSquare icon="people-outline" size={40} />}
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

/** A titled card of rows with how many there are; a plain line when there are none. */
function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <Section title={title} right={<StatusChip label={String(count)} tone={count ? "amber" : "zinc"} />}>
      {count === 0 ? <Text className="p-4 text-base text-muted">{empty}</Text> : children}
    </Section>
  );
}

function Row({ label, hint, onPress, left, title, subtitle, right }: { label: string; hint?: string; onPress: () => void; left?: ReactNode; title: string; subtitle: string; right?: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-subtle">
      {left}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
          {title}
        </Text>
        <Text numberOfLines={2} className="text-[13px] text-muted">
          {subtitle}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}
