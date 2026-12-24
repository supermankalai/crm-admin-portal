import { Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { absoluteUrl } from "@/lib/config";
import { useStudio } from "@/lib/studio-queries";

/** Home: the way into GymPilot Studio, with the clip count and whether the member's plan unlocks it. */
export function StudioRow({ onOpen }: { onOpen: () => void }) {
  const studio = useStudio();
  const data = studio.data;
  const line = data ? (data.unlocked ? `Unlocked by your ${data.planName} plan` : "Free with longer plans") : "Exercise videos";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`GymPilot Studio. ${line}`} onPress={onOpen}>
      <View testID="studio-card" className="gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <View className="flex-row items-center gap-3">
          <View className="h-11 w-11 items-center justify-center rounded-full bg-amber-100">
            <Ionicons name="sparkles" size={22} color="#d97706" />
          </View>
          <View className="flex-1">
            <Text className="text-base font-semibold text-zinc-900">GymPilot Studio</Text>
            {data ? <Text className="text-sm text-zinc-600">{data.clips.length} exercise videos</Text> : null}
            <Text className="text-sm font-medium text-amber-700">{line}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#71717a" />
        </View>
        {data && data.clips.length > 0 ? (
          <View className="flex-row gap-2">
            {data.clips.slice(0, 4).map((c) => (
              <View key={c.id} className="aspect-video flex-1 overflow-hidden rounded-lg bg-zinc-200">
                <Image source={{ uri: absoluteUrl(c.thumbUrl) ?? undefined }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
