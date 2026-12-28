import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { absoluteUrl } from "@/lib/config";
import type { StudioClip } from "@/lib/studio-queries";

/** A clip's still image and name; "Free" for members without Studio, a lock when it needs a longer plan. */
export function ClipTile({ clip, unlocked, onPress, wide }: { clip: StudioClip; unlocked: boolean; onPress: () => void; wide?: boolean }) {
  const state = clip.locked ? ", locked" : clip.free && !unlocked ? ", free" : "";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${clip.name}${state}`} onPress={onPress} className={wide ? "flex-1" : "w-40"}>
      <View className="aspect-video overflow-hidden rounded-2xl bg-subtle">
        <Image source={{ uri: absoluteUrl(clip.thumbUrl) ?? undefined }} style={{ width: "100%", height: "100%" }} contentFit="cover" transition={150} />
        {clip.locked ? (
          <View className="absolute inset-0 items-center justify-center bg-scrim">
            {/* White over the dimmed picture, on both themes. */}
            <Ionicons name="lock-closed" size={22} color="white" />
          </View>
        ) : (
          <View className="absolute bottom-1.5 right-1.5 h-7 w-7 items-center justify-center rounded-full bg-scrim">
            <Ionicons name="play" size={14} color="white" />
          </View>
        )}
        {clip.free && !unlocked ? (
          <View className="absolute left-1.5 top-1.5 rounded-full bg-card px-2 py-0.5">
            <Text className="text-xs font-semibold text-ink">Free</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={2} className="mt-1.5 text-sm font-semibold text-ink">
        {clip.name}
      </Text>
    </Pressable>
  );
}
