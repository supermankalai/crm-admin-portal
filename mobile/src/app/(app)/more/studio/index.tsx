import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { STUDIO_GROUP_LABELS, STUDIO_GROUPS, STUDIO_SET_LABELS, STUDIO_SETS } from "@fitcrm/shared/domain/studio";
import { Button } from "@/components/ui";
import { useClipActions } from "@/components/studio/clip-actions";
import { ClipTile } from "@/components/studio/clip-tile";
import { useSession } from "@/hooks/use-session";
import { date } from "@/lib/format";
import { useStudio, useStudioSet } from "@/lib/studio-queries";

/** GymPilot Studio: exercise clips by body part, Men / Women. A dark, "premium" screen. */
export default function StudioScreen() {
  const router = useRouter();
  const { gym } = useSession();
  const studio = useStudio();
  const [set, setSet] = useStudioSet();
  const gymName = studio.data?.gymName ?? gym?.name ?? "your gym";
  const actions = useClipActions(gymName);

  if (studio.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-950">
        <ActivityIndicator accessibilityLabel="Loading" color="#fbbf24" />
      </View>
    );
  }
  if (!studio.data) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-zinc-950 p-6">
        <Text className="text-center text-base text-zinc-300">Studio couldn&apos;t load.</Text>
        <Button label="Try again" variant="secondary" onPress={() => void studio.refetch()} />
      </View>
    );
  }
  const data = studio.data;
  const clips = data.clips.filter((c) => c.set === set);
  const groups = STUDIO_GROUPS.map((g) => ({ group: g, clips: clips.filter((c) => c.group === g) })).filter((g) => g.clips.length > 0);

  return (
    <View className="flex-1 bg-zinc-950">
      <ScrollView contentContainerClassName="gap-6 p-4 pb-12" refreshControl={<RefreshControl refreshing={studio.isRefetching} onRefresh={() => void studio.refetch()} tintColor="#fbbf24" />}>
        <View className="gap-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Ionicons name="sparkles" size={20} color="#fbbf24" />
              <Text accessibilityRole="header" className="text-xl font-bold text-white">
                GymPilot Studio
              </Text>
            </View>
            <View className="flex-row rounded-full bg-zinc-800 p-1">
              {STUDIO_SETS.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  accessibilityState={{ selected: s === set }}
                  onPress={() => setSet(s)}
                  className={`min-h-9 justify-center rounded-full px-4 ${s === set ? "bg-amber-400" : ""}`}
                >
                  <Text className={`text-sm font-semibold ${s === set ? "text-zinc-900" : "text-zinc-300"}`}>{STUDIO_SET_LABELS[s]}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          {data.unlocked ? (
            <View className="flex-row items-center gap-2 rounded-2xl bg-amber-400/15 p-3">
              <Ionicons name="checkmark-circle" size={20} color="#fbbf24" />
              <Text className="flex-1 text-sm text-amber-100">
                Unlocked by your {data.planName} plan · until {date(data.until!)}
              </Text>
            </View>
          ) : (
            <View className="gap-3 rounded-2xl bg-zinc-900 p-4">
              <Text className="text-sm text-zinc-200">1 free video in each group. Get them all with a longer plan.</Text>
              <Button label="Upgrade my gym plan" onPress={actions.upgrade} />
            </View>
          )}
        </View>

        {groups.map(({ group, clips: list }) => (
          <View key={group} className="gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-semibold text-white">
                {STUDIO_GROUP_LABELS[group]} ({list.length})
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`See all ${STUDIO_GROUP_LABELS[group]}`} onPress={() => router.push({ pathname: "/more/studio/[group]", params: { group, set } })} className="min-h-11 justify-center px-2">
                <Text className="text-sm font-medium text-amber-400">See all</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3">
              {list.slice(0, 12).map((c) => (
                <ClipTile key={c.id} clip={c} unlocked={data.unlocked} onPress={() => actions.open(c)} />
              ))}
            </ScrollView>
          </View>
        ))}
      </ScrollView>
      {actions.overlays}
    </View>
  );
}
