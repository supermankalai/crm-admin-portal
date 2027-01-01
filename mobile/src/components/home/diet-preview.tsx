import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { mealTimeLabel } from "@fitcrm/shared/domain/diet";
import { Text } from "@/components/text";
import { FoodPhoto, Ring } from "@/components/diet/diet-ui";
import { useCardStyle } from "@/components/ui";
import { foodsLine, mealPhoto, ticked } from "@/lib/diet";
import { hasPlan, useMemberDiet } from "@/lib/diet-queries";
import { SectionHeader } from "./announcements-preview";

/**
 * Today's diet on Home: calories so far and the next meal to eat. Only for members with a diet
 * plan; nothing shows while it loads or if it fails (the Diet screen has the details).
 */
export function DietPreview() {
  const router = useRouter();
  const card = useCardStyle();
  const q = useMemberDiet();
  if (!hasPlan(q.data)) return null;
  const day = q.data;
  const { done, total } = ticked(day);
  const next = day.meals.find((m) => !m.log) ?? null;
  const open = () => router.push("/diet");

  return (
    <View className="gap-2.5">
      <SectionHeader title="Today's diet" action="Open" actionLabel="Open today's diet" onAction={open} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Today's diet: ${day.eaten.kcal} of ${day.targets.kcal} calories, ${done} of ${total} meals ticked${next ? `. Next: ${next.name}, ${foodsLine(next)}` : ""}`}
        onPress={open}
        style={card}
        className="flex-row items-center gap-4 rounded-[22px] bg-card p-4 active:opacity-80"
      >
        <Ring value={day.eaten.kcal} target={day.targets.kcal} size={84} stroke={9}>
          <Text className="text-base font-extrabold tabular-nums text-ink">{day.eaten.kcal}</Text>
          <Text className="text-[11px] text-muted">of {day.targets.kcal}</Text>
        </Ring>
        <View className="flex-1 gap-1">
          <Text className="text-sm font-medium text-muted">
            {done} of {total} meals ticked
          </Text>
          {next ? (
            <View className="flex-row items-center gap-2.5">
              <FoodPhoto url={mealPhoto(next)} size={40} />
              <View className="flex-1">
                <Text className="text-base font-bold text-ink">
                  {next.name}
                  {next.atMinute !== null ? <Text className="text-sm font-medium text-muted">{`  ${mealTimeLabel(next.atMinute)}`}</Text> : null}
                </Text>
                <Text className="text-sm text-muted" numberOfLines={1}>
                  {foodsLine(next)}
                </Text>
              </View>
            </View>
          ) : (
            <Text className="text-base font-bold text-ink">{total ? "All meals ticked. Nice work." : "No meals planned today."}</Text>
          )}
        </View>
      </Pressable>
    </View>
  );
}
