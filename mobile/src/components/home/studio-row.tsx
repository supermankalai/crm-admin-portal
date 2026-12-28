import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconSquare } from "@/components/blocks";
import { absoluteUrl } from "@/lib/config";
import { useStudio } from "@/lib/studio-queries";

/** Home: the way into GymPilot Studio, with the clip count and whether the member's plan unlocks it. */
export function StudioRow({ onOpen }: { onOpen: () => void }) {
  const studio = useStudio();
  const data = studio.data;
  const line = data ? (data.unlocked ? `Unlocked by your ${data.planName} plan` : "Free with longer plans") : "Exercise videos";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`GymPilot Studio. ${line}`} onPress={onOpen}>
      <View testID="studio-card" className="gap-3 rounded-[18px] bg-amber-100 p-4">
        <View className="flex-row items-center gap-3">
          <IconSquare icon="sparkles" topic="expiring" size={44} />
          <View className="flex-1">
            <Text className="text-base font-bold text-zinc-900">GymPilot Studio</Text>
            {data ? <Text className="text-sm text-zinc-700">{data.clips.length} exercise videos</Text> : null}
            <Text className="text-sm font-semibold text-amber-800">{line}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#52525b" />
        </View>
        {data && data.clips.length > 0 ? (
          <View className="flex-row gap-2">
            {data.clips.slice(0, 4).map((c) => (
              <View key={c.id} className="aspect-video flex-1 overflow-hidden rounded-lg bg-amber-200">
                <Image source={{ uri: absoluteUrl(c.thumbUrl) ?? undefined }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
