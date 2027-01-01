import { useState } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { addDays, diffDays } from "@fitcrm/shared/domain/dates";
import { DAY_TYPE_LABELS, DIET_GOAL_LABELS, litres, targetState, targetText, type DayType } from "@fitcrm/shared/domain/diet";
import { BandAction, BandText } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { dayName } from "@/components/day-strip";
import { Bar, MealCard, Ring } from "@/components/diet/diet-ui";
import { Screen } from "@/components/screen";
import { Text } from "@/components/text";
import { StatusChip } from "@/components/status-chip";
import { Card, ChipGroup, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { followTone, ticked } from "@/lib/diet";
import { hasPlan, useLogMeal, useMemberDiet, useSetDayType, useSetWater, type DietDay } from "@/lib/diet-queries";
import { errorMessage } from "@/lib/errors";
import { date as formatDate } from "@/lib/format";
import { useTheme } from "@/lib/theme";

/** How many days back a member can look at and tick (today and the 6 before it). */
const BACK_DAYS = 6;
/** The most glasses of water the server takes for a day. */
const MAX_GLASSES = 40;

/**
 * The member's diet plan for today (or one of the last 6 days): calories and protein against the
 * plan, water, and the day's meals to tick. Tapping a meal opens its swaps and photo.
 */
export default function DietToday() {
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const writable = !!gym?.access.writable;
  const [date, setDate] = useState<string | undefined>(undefined);
  const q = useMemberDiet(date);
  const log = useLogMeal();
  const water = useSetWater();
  const dayType = useSetDayType();
  const day = hasPlan(q.data) ? q.data : null;
  const canWrite = online && writable;
  const error = log.error ?? water.error ?? dayType.error;

  return (
    <Screen
      title="Today's diet"
      onRefresh={() => q.refetch()}
      hero={
        day ? (
          <View className="gap-2">
            <BandText faint className="text-[15px]">
              {day.plan.title} · from {day.plan.trainer}
            </BandText>
            <View className="flex-row gap-2">
              <View className="flex-1">
                <BandAction label="Shopping list" icon="cart-outline" onPress={() => router.push("/diet/shopping")} />
              </View>
            </View>
          </View>
        ) : undefined
      }
    >
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 w-full rounded-[22px]" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : !day ? (
        <EmptyState icon="nutrition-outline" title="No diet plan yet" description="When your trainer gives you a diet plan, your meals for the day show up here to tick off." />
      ) : (
        <>
          <DayStepper day={day} onChange={(d) => setDate(d === day.today ? undefined : d)} />
          <FormError message={error ? errorMessage(error) : null} />
          <Numbers day={day} canWrite={canWrite} saving={water.isPending} onWater={(glasses) => water.mutate({ onDate: day.date, glasses })} />

          {day.plan.hasRestDay ? (
            <ChipGroup<DayType>
              label="Today is a"
              options={(["WORKOUT", "REST"] as const).map((v) => ({ value: v, label: DAY_TYPE_LABELS[v] }))}
              value={day.dayType}
              onChange={(v) => canWrite && v !== day.dayType && dayType.mutate({ onDate: day.date, dayType: v })}
            />
          ) : null}

          <SectionHeading title={`Meals · ${ticked(day).done} of ${ticked(day).total} ticked`} />
          {day.meals.length === 0 ? (
            <Text_ text={`Your plan has no ${day.dayType === "REST" ? "rest-day" : "workout-day"} meals yet.`} />
          ) : (
            day.meals.map((m) => (
              <MealCard
                key={m.id}
                meal={m}
                tickDisabled={!canWrite || log.isPending}
                onTick={() => log.mutate({ mealId: m.id, onDate: day.date, status: "AS_PLANNED", swapFoodId: null })}
                onOpen={() => router.push({ pathname: "/diet/meal", params: { mealId: m.id, ...(day.date === day.today ? {} : { date: day.date }) } })}
              />
            ))
          )}

          <Card className="gap-3">
            <View className="flex-row items-center justify-between">
              <Text_ text="This week" bold />
              {day.week.pct !== null ? <StatusChip label={`${day.week.pct}% followed`} tone={followTone(day.week.pct)} /> : null}
            </View>
            <Text_ text={day.week.counted ? `${day.week.followed} of ${day.week.counted} meals eaten as planned or swapped.` : "Tick your meals and your week shows up here."} muted />
          </Card>

          {day.plan.notes ? (
            <Card className="flex-row gap-3">
              <IconSquare icon="chatbubble-ellipses-outline" />
              <View className="flex-1 gap-0.5">
                <Text_ text={`${day.plan.trainer}, your trainer`} bold />
                <Text_ text={day.plan.notes} muted />
              </View>
            </Card>
          ) : null}
          <Text_ text={`${DIET_GOAL_LABELS[day.plan.goal]} plan${day.plan.reviewOn ? ` · review on ${formatDate(day.plan.reviewOn)}` : ""}`} muted small />
        </>
      )}
    </Screen>
  );
}

function Text_({ text, bold, muted, small }: { text: string; bold?: boolean; muted?: boolean; small?: boolean }) {
  return <Text className={`${small ? "text-sm" : "text-base"} ${bold ? "font-bold" : ""} ${muted ? "text-muted" : "text-ink"}`}>{text}</Text>;
}

/** "‹ Today, 2 Jan ›": step back up to 6 days to tick a day you missed. */
function DayStepper({ day, onChange }: { day: DietDay; onChange: (d: string) => void }) {
  const t = useTheme();
  const back = diffDays(day.date, day.today);
  const name = dayName(day.date, day.today);
  const label = back === 1 ? `Yesterday, ${name.bottom}` : name.spoken;
  const step = (n: number, enabled: boolean, icon: "chevron-back" | "chevron-forward", a11y: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ disabled: !enabled }} disabled={!enabled} onPress={() => onChange(addDays(day.date, n))} hitSlop={6} className={`h-11 w-11 items-center justify-center rounded-full bg-subtle ${enabled ? "" : "opacity-40"}`}>
      <Ionicons name={icon} size={20} color={t.ink} />
    </Pressable>
  );
  return (
    <View className="flex-row items-center justify-between">
      {step(-1, back < BACK_DAYS, "chevron-back", "Previous day")}
      <View className="items-center" accessibilityLiveRegion="polite">
        <Text_ text={label} bold />
        <Text_ text={DAY_TYPE_LABELS[day.dayType]} muted small />
      </View>
      {step(1, back > 0, "chevron-forward", "Next day")}
    </View>
  );
}

/** Calories as a ring, protein and carbs as bars, and water in glasses. */
function Numbers({ day, canWrite, saving, onWater }: { day: DietDay; canWrite: boolean; saving: boolean; onWater: (glasses: number) => void }) {
  const t = useTheme();
  const kcal = targetState(day.eaten.kcal, day.targets.kcal);
  const glasses = day.water.glasses;
  const waterBtn = (delta: number, icon: "remove" | "add", a11y: string) => {
    const next = glasses + delta;
    const ok = canWrite && !saving && next >= 0 && next <= MAX_GLASSES;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={() => onWater(next)} hitSlop={4} className={`h-11 w-11 items-center justify-center rounded-full bg-subtle ${ok ? "" : "opacity-40"}`}>
        <Ionicons name={icon} size={20} color={t.ink} />
      </Pressable>
    );
  };
  return (
    <Card className="gap-4">
      <View className="flex-row items-center gap-4">
        <Ring value={day.eaten.kcal} target={day.targets.kcal}>
          <View className="items-center" accessible accessibilityLabel={`${day.eaten.kcal} of ${day.targets.kcal} calories eaten`}>
            <Text_ text={String(day.eaten.kcal)} bold />
            <Text_ text={`of ${day.targets.kcal} kcal`} muted small />
          </View>
        </Ring>
        <View className="flex-1 gap-3">
          <Bar label="Protein" value={day.eaten.protein} target={day.targets.protein} unit="g" />
          <Bar label="Carbs" value={day.eaten.carbs} target={day.targets.carbs} unit="g" />
          {kcal.state === "over" ? <Text_ text={`${targetText(kcal)} kcal`} muted small /> : null}
        </View>
      </View>
      <View className="flex-row items-center gap-3 rounded-2xl bg-subtle p-3">
        <Ionicons name="water-outline" size={22} color={t.ink} />
        <View className="flex-1" accessible accessibilityLabel={`Water: ${glasses} of ${day.water.goal} glasses`}>
          <Text_ text={`${litres(glasses)} L of ${litres(day.water.goal)} L`} bold />
          <Text_ text={`${glasses} of ${day.water.goal} glasses`} muted small />
        </View>
        {waterBtn(-1, "remove", "One glass less")}
        {waterBtn(1, "add", "Add a glass of water")}
      </View>
    </Card>
  );
}
