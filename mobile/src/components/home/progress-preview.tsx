import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { ProgressChart } from "@/components/progress-chart";
import { Button, Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useMemberProgress } from "@/lib/fitness-queries";
import { localDay } from "@/lib/format";
import { weeklyVisits } from "@/lib/home";
import { useRecentVisits } from "@/lib/member-queries";
import { SectionHeader } from "./announcements-preview";

type Metric = "weight" | "visits";

/** Weight over time, or visits per week for the last 8 weeks. */
export function ProgressPreview() {
  const router = useRouter();
  const { fill, onFill } = useBrand();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const [metric, setMetric] = useState<Metric>("weight");
  const progress = useMemberProgress();
  const visits = useRecentVisits();

  const weights = useMemo(
    () =>
      (progress.data?.entries ?? [])
        .filter((e) => typeof e.values.weightKg === "number")
        .map((e) => ({ date: e.recordedOn, value: e.values.weightKg! }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [progress.data],
  );
  const weekly = useMemo(() => weeklyVisits(visits.data?.items ?? [], localDay(new Date().toISOString(), tz), tz), [visits.data, tz]);
  const shown = metric === "weight" ? progress : visits;
  const loading = shown.isPending;
  const failed = !shown.data && shown.isError;

  return (
    <View className="gap-2.5">
      <SectionHeader title="Your progress" action="Track" actionLabel="Track progress" onAction={() => router.push("/progress")} />
      <Card>
        <View accessibilityRole="radiogroup" className="mb-3 flex-row gap-2">
          {(["weight", "visits"] as const).map((m) => {
            const on = metric === m;
            return (
              <Pressable
                key={m}
                accessibilityRole="radio"
                accessibilityLabel={m === "weight" ? "Weight" : "Visits"}
                accessibilityState={{ selected: on }}
                onPress={() => setMetric(m)}
                style={on ? { backgroundColor: fill } : undefined}
                className={`min-h-11 justify-center rounded-full px-4 ${on ? "" : "border border-line bg-card"}`}
              >
                <Text style={on ? { color: onFill } : undefined} className={`text-[15px] ${on ? "font-bold" : "font-medium text-ink"}`}>
                  {m === "weight" ? "Weight" : "Visits"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {loading ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : failed ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your progress. Try again" onPress={() => shown.refetch()} className="min-h-11 justify-center">
            <Text className="text-base text-bad">{errorMessage(shown.error)} Tap to try again.</Text>
          </Pressable>
        ) : metric === "weight" ? (
          weights.length ? (
            <ProgressChart points={weights} unit="kg" label="Weight" />
          ) : (
            <View className="items-start gap-3">
              <Text className="text-base text-muted">Log your weight every week or two to see it here.</Text>
              <Button label="Log your weight" variant="soft" icon="add" onPress={() => router.push("/progress/log")} />
            </View>
          )
        ) : (
          <ProgressChart points={weekly} unit="visits" label="Visits per week" />
        )}
      </Card>
    </View>
  );
}
