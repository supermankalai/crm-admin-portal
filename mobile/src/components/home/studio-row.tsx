import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconSquare } from "@/components/blocks";
import { useCardStyle } from "@/components/ui";
import { absoluteUrl } from "@/lib/config";
import { useTheme } from "@/lib/theme";
import { useStudio } from "@/lib/studio-queries";

/** Home: the way into GymPilot Studio, with the clip count and whether the member's plan unlocks it. */
export function StudioRow({ onOpen }: { onOpen: () => void }) {
  const studio = useStudio();
  const t = useTheme();
  const card = useCardStyle();
  const data = studio.data;
  const line = data ? (data.unlocked ? `Unlocked by your ${data.planName} plan` : "Free with longer plans") : "Exercise videos";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`GymPilot Studio. ${line}`} onPress={onOpen}>
      <View testID="studio-card" style={card} className="gap-3 rounded-[22px] bg-card p-4">
        <View className="flex-row items-center gap-3">
          <IconSquare icon="play" size={44} />
          <View className="flex-1">
            <Text className="text-base font-bold text-ink">GymPilot Studio</Text>
            {data ? <Text className="text-sm text-muted">{data.clips.length} exercise videos</Text> : null}
            <Text className="text-sm font-semibold text-ink">{line}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={t.muted} />
        </View>
        {data && data.clips.length > 0 ? (
          <View className="flex-row gap-2">
            {data.clips.slice(0, 4).map((c) => (
              <View key={c.id} className="aspect-video flex-1 overflow-hidden rounded-lg bg-subtle">
                <Image source={{ uri: absoluteUrl(c.thumbUrl) ?? undefined }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
