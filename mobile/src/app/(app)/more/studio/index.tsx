import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { STUDIO_GROUP_LABELS, STUDIO_GROUPS, STUDIO_SET_LABELS, STUDIO_SETS } from "@fitcrm/shared/domain/studio";
import { BandTail, BandText, OVERLAP } from "@/components/band-header";
import { SectionHeading } from "@/components/blocks";
import { Button, LIFT } from "@/components/ui";
import { useClipActions } from "@/components/studio/clip-actions";
import { ClipTile } from "@/components/studio/clip-tile";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { date } from "@/lib/format";
import { withAlpha } from "@/lib/palette";
import { useStudio, useStudioSet } from "@/lib/studio-queries";

/** GymPilot Studio: exercise clips by body part, Men / Women, on the app's light look with an amber accent. */
export default function StudioScreen() {
  const router = useRouter();
  const { gym } = useSession();
  const studio = useStudio();
  const [set, setSet] = useStudioSet();
  const gymName = studio.data?.gymName ?? gym?.name ?? "your gym";
  const actions = useClipActions(gymName);
  const { onBrand, brandText } = useBrand();

  if (studio.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-100">
        <ActivityIndicator accessibilityLabel="Loading" color="#d97706" />
      </View>
    );
  }
  if (!studio.data) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-zinc-100 p-6">
        <Text className="text-center text-base text-zinc-600">Studio couldn&apos;t load.</Text>
        <Button label="Try again" variant="secondary" onPress={() => void studio.refetch()} />
      </View>
    );
  }
  const data = studio.data;
  const clips = data.clips.filter((c) => c.set === set);
  const groups = STUDIO_GROUPS.map((g) => ({ group: g, clips: clips.filter((c) => c.group === g) })).filter((g) => g.clips.length > 0);

  return (
    <View className="flex-1 bg-zinc-100">
      <ScrollView contentContainerClassName="pb-12" refreshControl={<RefreshControl refreshing={studio.isRefetching} onRefresh={() => void studio.refetch()} tintColor="#d97706" />}>
        <BandTail overlap>
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons name="sparkles" size={18} color={onBrand} />
              <BandText faint className="flex-1 text-[15px]">
                Exercise videos by body part
              </BandText>
            </View>
            <View style={{ backgroundColor: withAlpha(onBrand, 0.18) }} className="flex-row rounded-full p-1">
              {STUDIO_SETS.map((s) => {
                const on = s === set;
                return (
                  <Pressable key={s} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setSet(s)} className={`min-h-9 justify-center rounded-full px-4 ${on ? "bg-white" : ""}`}>
                    <Text style={{ color: on ? brandText : onBrand }} className={`text-sm ${on ? "font-bold" : "font-medium"}`}>
                      {STUDIO_SET_LABELS[s]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </BandTail>
        <View className="gap-6 px-4" style={{ marginTop: -OVERLAP }}>
          {data.unlocked ? (
            <View style={LIFT} className="flex-row items-center gap-3 rounded-[18px] bg-amber-100 p-3.5">
              <Ionicons name="checkmark-circle" size={22} color="#d97706" />
              <Text className="flex-1 text-sm font-medium text-amber-900">
                Unlocked by your {data.planName} plan · until {date(data.until!)}
              </Text>
            </View>
          ) : (
            <View style={LIFT} className="gap-3 rounded-[18px] bg-white p-4">
              <View className="flex-row items-center gap-3">
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-amber-100">
                  <Ionicons name="lock-open" size={18} color="#d97706" />
                </View>
                <Text className="flex-1 text-sm text-zinc-700">1 free video in each group. Get them all with a longer plan.</Text>
              </View>
              <Button label="Upgrade my gym plan" onPress={actions.upgrade} />
            </View>
          )}

          {groups.map(({ group, clips: list }) => (
            <View key={group} className="gap-3">
              <SectionHeading
                icon="play"
                topic="expiring"
                title={`${STUDIO_GROUP_LABELS[group]} (${list.length})`}
                right={
                  <Pressable accessibilityRole="button" accessibilityLabel={`See all ${STUDIO_GROUP_LABELS[group]}`} onPress={() => router.push({ pathname: "/more/studio/[group]", params: { group, set } })} className="min-h-11 justify-center px-2">
                    <Text className="text-sm font-bold text-amber-700">See all</Text>
                  </Pressable>
                }
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3">
                {list.slice(0, 12).map((c) => (
                  <ClipTile key={c.id} clip={c} unlocked={data.unlocked} onPress={() => actions.open(c)} />
                ))}
              </ScrollView>
            </View>
          ))}
        </View>
      </ScrollView>
      {actions.overlays}
    </View>
  );
}
