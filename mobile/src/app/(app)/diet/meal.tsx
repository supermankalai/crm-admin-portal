import { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Stack, useLocalSearchParams } from "expo-router";
import { usePreventScreenCapture } from "expo-screen-capture";
import { itemTotals, mealTimeLabel } from "@fitcrm/shared/domain/diet";
import { SectionHeading } from "@/components/blocks";
import { FoodPhoto } from "@/components/diet/diet-ui";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Button, Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { absoluteUrl } from "@/lib/config";
import { amount, MEAL_STATE_CHIP, mainItems, mealState, mealTotals, swapItems } from "@/lib/diet";
import { hasPlan, useLogMeal, useMealPhoto, useMemberDiet, useUndoMeal, type DietMeal } from "@/lib/diet-queries";
import { errorMessage } from "@/lib/errors";
import { useTheme } from "@/lib/theme";

/**
 * One meal: its foods with photos and amounts, the swaps the trainer allows, and the buttons to log
 * it (as planned, a swap, or skipped). A ticked meal can get a photo, private to the member and
 * their trainer.
 */
export default function MealScreen() {
  usePreventScreenCapture();
  const { mealId, date } = useLocalSearchParams<{ mealId: string; date?: string }>();
  const q = useMemberDiet(date);
  const day = hasPlan(q.data) ? q.data : null;
  const meal = day?.meals.find((m) => m.id === mealId) ?? null;

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10">
      <Stack.Screen options={{ title: meal?.name ?? "Meal" }} />
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-[22px]" />
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : !day || !meal ? (
        <EmptyState icon="nutrition-outline" title="Meal not found" description="It may have changed in your plan. Go back to today's diet." />
      ) : (
        <MealBody meal={meal} onDate={day.date} />
      )}
    </ScrollView>
  );
}

function MealBody({ meal, onDate }: { meal: DietMeal; onDate: string }) {
  const online = useOnline();
  const { gym } = useSession();
  const t = useTheme();
  const { fill, onFill } = useBrand();
  const log = useLogMeal();
  const undo = useUndoMeal();
  const photo = useMealPhoto();
  const swaps = swapItems(meal);
  const state = mealState(meal);
  const [swapId, setSwapId] = useState<string | null>(meal.log?.swapFoodId ?? null);
  const canWrite = online && !!gym?.access.writable;
  const busy = log.isPending || undo.isPending || photo.isPending;
  const totals = mealTotals(meal);
  const time = mealTimeLabel(meal.atMinute);
  const error = log.error ?? undo.error ?? photo.error;

  const addPhoto = async (source: "camera" | "library") => {
    const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", `Allow access to your ${source === "camera" ? "camera" : "photos"} in Settings to add a meal photo.`, [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7, exif: false, allowsEditing: false };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets[0]) return;
    photo.mutate({ mealId: meal.id, onDate, uri: result.assets[0].uri });
  };
  const choosePhoto = () =>
    Alert.alert("Add a meal photo", "Only you, your trainers and the gym's managers can see it. Location data is removed.", [
      { text: "Take photo", onPress: () => addPhoto("camera") },
      { text: "Choose from library", onPress: () => addPhoto("library") },
      { text: "Cancel", style: "cancel" },
    ]);

  return (
    <>
      <View className="gap-1">
        <Text className="text-sm text-muted">
          {time ? `${time} · ` : ""}
          {totals.kcal} kcal · {totals.protein}g protein
        </Text>
        {state !== "open" ? <StatusChip label={MEAL_STATE_CHIP[state].label} tone={MEAL_STATE_CHIP[state].tone} /> : null}
      </View>

      <Card className="gap-3">
        {mainItems(meal).map((i) => (
          <View key={i.food.id} className="flex-row items-center gap-3" accessible accessibilityLabel={`${i.food.name}, ${amount(i)}, ${itemTotals(i.food, i.qtyTenths).kcal} calories`}>
            <FoodPhoto url={i.food.photoUrl} size={64} />
            <View className="flex-1">
              <Text className="text-base font-bold text-ink">{i.food.name}</Text>
              <Text className="text-sm text-muted">
                {amount(i)} · {itemTotals(i.food, i.qtyTenths).kcal} kcal
              </Text>
            </View>
          </View>
        ))}
      </Card>

      {swaps.length ? (
        <View className="gap-2">
          <SectionHeading title="Your trainer allows these instead" />
          <View accessibilityRole="radiogroup" accessibilityLabel="Swap foods" className="gap-2">
            {swaps.map((i) => {
              const on = swapId === i.food.id;
              return (
                <Pressable
                  key={i.food.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, checked: on }}
                  accessibilityLabel={`${i.food.name}, ${amount(i)}, ${itemTotals(i.food, i.qtyTenths).kcal} calories`}
                  onPress={() => setSwapId(on ? null : i.food.id)}
                  className={`min-h-11 flex-row items-center gap-3 rounded-2xl p-2.5 ${on ? "" : "border border-line bg-card"}`}
                  style={on ? { backgroundColor: fill } : undefined}
                >
                  <FoodPhoto url={i.food.photoUrl} size={48} />
                  <View className="flex-1">
                    <Text className="text-base font-semibold" style={{ color: on ? onFill : t.ink }}>
                      {i.food.name}
                    </Text>
                    <Text className="text-sm" style={{ color: on ? onFill : t.muted }}>
                      {amount(i)} · {itemTotals(i.food, i.qtyTenths).kcal} kcal
                    </Text>
                  </View>
                  {on ? <Ionicons name="checkmark-circle" size={22} color={onFill} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <FormError message={error ? errorMessage(error) : null} />

      {swapId ? (
        <Button label="I ate the swap" icon="swap-horizontal" onPress={() => log.mutate({ mealId: meal.id, onDate, status: "SWAPPED", swapFoodId: swapId })} loading={log.isPending} disabled={!canWrite || busy} />
      ) : (
        <Button label="I ate this" icon="checkmark" onPress={() => log.mutate({ mealId: meal.id, onDate, status: "AS_PLANNED", swapFoodId: null })} loading={log.isPending} disabled={!canWrite || busy || state === "done"} />
      )}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button label="Skipped or ate out" variant="secondary" onPress={() => log.mutate({ mealId: meal.id, onDate, status: "SKIPPED", swapFoodId: null })} disabled={!canWrite || busy || state === "skipped"} />
        </View>
        {state !== "open" ? <Button label="Untick" variant="ghost" onPress={() => undo.mutate({ mealId: meal.id, onDate })} loading={undo.isPending} disabled={!canWrite || busy} /> : null}
      </View>

      {state !== "open" ? (
        <Card className="gap-3">
          <SectionHeading title="Meal photo" />
          {meal.log?.photoUrl ? (
            <Image source={{ uri: absoluteUrl(meal.log.photoUrl) ?? undefined }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 16 }} contentFit="cover" cachePolicy="none" accessibilityLabel={`Your photo of ${meal.name}`} accessibilityIgnoresInvertColors />
          ) : (
            <Text className="text-sm text-muted">Show your trainer what you ate. Only you, your trainers and the gym&apos;s managers can see it.</Text>
          )}
          <Button label={photo.isPending ? "Uploading…" : meal.log?.photoUrl ? "Change photo" : "Add photo"} icon="camera-outline" variant="soft" onPress={choosePhoto} disabled={!canWrite || busy} />
        </Card>
      ) : null}
    </>
  );
}
