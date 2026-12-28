import { ActivityIndicator, FlatList, View } from "react-native";
import { Text } from "@/components/text";
import { Stack, useLocalSearchParams } from "expo-router";
import { STUDIO_GROUP_LABELS, STUDIO_GROUPS, STUDIO_SET_LABELS, type StudioGroup, type StudioSet } from "@fitcrm/shared/domain/studio";
import { BandTail } from "@/components/band-header";
import { useClipActions } from "@/components/studio/clip-actions";
import { ClipTile } from "@/components/studio/clip-tile";
import { useSession } from "@/hooks/use-session";
import { useStudio } from "@/lib/studio-queries";
import { useTheme } from "@/lib/theme";

/** Every clip in one group, two per row. */
export default function StudioGroupScreen() {
  const params = useLocalSearchParams<{ group?: string; set?: string }>();
  const group = (STUDIO_GROUPS as readonly string[]).includes(params.group ?? "") ? (params.group as StudioGroup) : "CHEST";
  const set: StudioSet = params.set === "WOMEN" ? "WOMEN" : "MEN";
  const { gym } = useSession();
  const t = useTheme();
  const studio = useStudio();
  const actions = useClipActions(studio.data?.gymName ?? gym?.name ?? "your gym");
  const clips = (studio.data?.clips ?? []).filter((c) => c.set === set && c.group === group);

  return (
    <View className="flex-1 bg-page">
      <Stack.Screen options={{ title: `${STUDIO_GROUP_LABELS[group]} · ${STUDIO_SET_LABELS[set]}` }} />
      <BandTail />
      {studio.isPending ? (
        <ActivityIndicator accessibilityLabel="Loading" color={t.muted} className="py-10" />
      ) : (
        <FlatList
          data={clips}
          keyExtractor={(c) => c.id}
          numColumns={2}
          columnWrapperClassName="gap-3"
          contentContainerClassName="gap-4 p-4 pb-12"
          ListEmptyComponent={<Text className="text-center text-base text-muted">No videos here yet.</Text>}
          renderItem={({ item }) => <ClipTile clip={item} unlocked={!!studio.data?.unlocked} onPress={() => actions.open(item)} wide />}
        />
      )}
      {actions.overlays}
    </View>
  );
}
