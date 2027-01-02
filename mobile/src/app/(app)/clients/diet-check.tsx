import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { InitialsAvatar, SectionHeading, Stat, StatStrip } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { checkNote, followTone, NUDGE_BELOW } from "@/lib/diet";
import { useDietCheck, type DietCheckRow } from "@/lib/diet-queries";
import { errorMessage } from "@/lib/errors";
import { dayMonth } from "@/lib/format";

/**
 * Diet check: the trainer's clients on a diet plan and how well they followed it this week, the
 * ones who need a nudge first. Tapping a name opens the client.
 */
export default function DietCheckScreen() {
  const q = useDietCheck();
  const rows = q.data?.rows ?? [];
  const nudge = rows.filter((r) => r.pct !== null && r.pct < NUDGE_BELOW).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  const rest = rows.filter((r) => !nudge.includes(r)).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  const counted = rows.reduce((n, r) => n + r.counted, 0);
  const followed = rows.reduce((n, r) => n + r.followed, 0);

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10">
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : !q.data || rows.length === 0 ? (
        <EmptyState icon="nutrition-outline" title="No clients on a diet plan" description="Give a client a diet plan from the web portal (Diet plans) and they show up here." />
      ) : (
        <>
          <Text className="text-base text-muted">
            This week, {dayMonth(q.data.weekStart)} to {dayMonth(q.data.weekEnd)}
          </Text>
          <StatStrip>
            <Stat value={String(rows.length)} label="On a diet plan" />
            <Stat value={counted ? `${Math.round((followed / counted) * 100)}%` : "—"} label="Meals followed" divider />
            <Stat value={String(q.data.needHelp)} label="Need a nudge" divider />
          </StatStrip>
          {nudge.length ? <Group title={`Need a nudge · under ${NUDGE_BELOW}%`} rows={nudge} /> : null}
          {rest.length ? <Group title={nudge.length ? "Doing fine" : "Your clients"} rows={rest} /> : null}
        </>
      )}
    </ScrollView>
  );
}

function Group({ title, rows }: { title: string; rows: DietCheckRow[] }) {
  const router = useRouter();
  return (
    <View className="gap-2">
      <SectionHeading title={title} />
      <Card className="gap-1 py-2">
        {rows.map((r, i) => (
          <Pressable
            key={r.memberId}
            accessibilityRole="button"
            accessibilityLabel={`${r.name}, ${r.planTitle}, ${r.pct === null ? "nothing due yet" : `${r.pct}% followed`}. ${checkNote(r)}`}
            onPress={() => router.push({ pathname: "/clients/[memberId]", params: { memberId: r.memberId } })}
            className={`min-h-11 flex-row items-center gap-3 py-2 ${i ? "border-t border-line" : ""}`}
          >
            <InitialsAvatar name={r.name} size={40} />
            <View className="flex-1">
              <Text className="text-base font-semibold text-ink">{r.name}</Text>
              <Text className="text-sm text-muted" numberOfLines={1}>
                {checkNote(r)}
              </Text>
            </View>
            <StatusChip label={r.pct === null ? "—" : `${r.pct}%`} tone={followTone(r.pct)} />
          </Pressable>
        ))}
      </Card>
    </View>
  );
}
