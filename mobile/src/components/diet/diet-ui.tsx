import { useState } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import Svg, { Circle } from "react-native-svg";
import { mealTimeLabel } from "@fitcrm/shared/domain/diet";
import { Text } from "@/components/text";
import { StatusChip } from "@/components/status-chip";
import { useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";
import { foodsLine, MEAL_STATE_CHIP, mealPhoto, mealState, mealTotals, ringFraction } from "@/lib/diet";
import type { DietMeal } from "@/lib/diet-queries";
import { useTheme } from "@/lib/theme";

/** A food's photo (built-in or the gym's own), or a plate icon when there is none or it fails. */
export function FoodPhoto({ url, size = 56, label }: { url: string | null; size?: number; label?: string }) {
  const t = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.28) };
  if (url && url !== failed) {
    return (
      <Image
        source={{ uri: absoluteUrl(url) ?? undefined }}
        style={box}
        contentFit="cover"
        cachePolicy="memory"
        accessibilityLabel={label}
        accessibilityIgnoresInvertColors
        onError={() => setFailed(url)}
      />
    );
  }
  return (
    <View style={box} className="items-center justify-center bg-subtle" accessibilityLabel={label}>
      <Ionicons name="restaurant-outline" size={Math.round(size * 0.42)} color={t.muted} />
    </View>
  );
}

/** A progress ring in the gym colour with the value in the middle. */
export function Ring({ value, target, size = 132, stroke = 12, children }: { value: number; target: number; size?: number; stroke?: number; children?: React.ReactNode }) {
  const t = useTheme();
  const { mark } = useBrand();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const fraction = ringFraction(value, target);
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.subtle} strokeWidth={stroke} fill="none" />
        {fraction > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={mark} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * fraction} ${c}`} /> : null}
      </Svg>
      {children}
    </View>
  );
}

/** A thin bar for protein or carbs against the target. */
export function Bar({ label, value, target, unit }: { label: string; value: number; target: number; unit: string }) {
  const { mark } = useBrand();
  const fraction = ringFraction(value, target);
  return (
    <View className="gap-1" accessible accessibilityLabel={`${label}: ${value}${unit} of ${target}${unit}`}>
      <View className="flex-row justify-between">
        <Text className="text-sm font-medium text-muted">{label}</Text>
        <Text className="text-sm font-bold tabular-nums text-ink">
          {Math.round(value)} / {target}
          {unit}
        </Text>
      </View>
      <View className="h-2 overflow-hidden rounded-full bg-subtle">
        <View style={{ width: `${fraction * 100}%`, backgroundColor: mark }} className="h-2 rounded-full" />
      </View>
    </View>
  );
}

/** One meal of the day: photo, time, foods and calories; tap to open it, the round button ticks it as planned. */
export function MealCard({ meal, onOpen, onTick, tickDisabled }: { meal: DietMeal; onOpen: () => void; onTick: () => void; tickDisabled?: boolean }) {
  const card = useCardStyle();
  const t = useTheme();
  const { fill, onFill } = useBrand();
  const state = mealState(meal);
  const totals = mealTotals(meal);
  const time = mealTimeLabel(meal.atMinute);
  const chip = state === "open" ? null : MEAL_STATE_CHIP[state];
  return (
    <View style={card} className="flex-row items-center gap-3 p-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${meal.name}${time ? `, ${time}` : ""}: ${foodsLine(meal)}, ${totals.kcal} calories${chip ? `, ${chip.label}` : ""}`}
        accessibilityHint="Opens the meal with its swaps and photo"
        onPress={onOpen}
        className="min-h-11 flex-1 flex-row items-center gap-3"
      >
        <FoodPhoto url={mealPhoto(meal)} />
        <View className="flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text className="text-base font-bold text-ink">{meal.name}</Text>
            {time ? <Text className="text-sm text-muted">{time}</Text> : null}
          </View>
          <Text className="text-sm text-muted" numberOfLines={2}>
            {foodsLine(meal) || "No foods yet"}
          </Text>
          <View className="flex-row items-center gap-2">
            <Text className="text-[13px] font-semibold tabular-nums text-muted">{totals.kcal} kcal</Text>
            {chip ? <StatusChip label={chip.label} tone={chip.tone} /> : null}
          </View>
        </View>
      </Pressable>
      {state === "open" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ate ${meal.name} as planned`}
          accessibilityState={{ disabled: !!tickDisabled }}
          disabled={tickDisabled}
          onPress={onTick}
          hitSlop={6}
          className={`h-11 w-11 items-center justify-center rounded-full border-2 border-line ${tickDisabled ? "opacity-50" : ""}`}
        >
          <Ionicons name="checkmark" size={22} color={t.muted} />
        </Pressable>
      ) : (
        <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: state === "skipped" ? t.subtle : fill }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name={state === "skipped" ? "remove" : "checkmark"} size={22} color={state === "skipped" ? t.muted : onFill} />
        </View>
      )}
    </View>
  );
}
