import { Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useVideoPlayer, VideoView } from "expo-video";
import Ionicons from "@expo/vector-icons/Ionicons";
import { STUDIO_GROUP_LABELS } from "@fitcrm/shared/domain/studio";
import type { StudioClip } from "@/lib/studio-queries";

/**
 * Full screen, looping, no sound. The signed link only lasts a few minutes, so the clip is cached on
 * the phone: later loops play from the cache instead of asking the server with a stale link.
 */
export function ClipPlayer({ clip, url, onClose }: { clip: StudioClip; url: string; onClose: () => void }) {
  const player = useVideoPlayer({ uri: url, useCaching: true }, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]}>
      <View className="flex-1 bg-black">
        <View className="flex-row items-center justify-between px-4 pb-2 pt-12">
          <View className="flex-1">
            <Text className="text-lg font-semibold text-white">{clip.name}</Text>
            <Text className="text-sm text-zinc-400">{STUDIO_GROUP_LABELS[clip.group]}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close video" onPress={onClose} className="h-11 w-11 items-center justify-center">
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
        </View>
        <View className="flex-1 justify-center bg-white">
          <VideoView player={player} nativeControls={false} contentFit="contain" style={{ width: "100%", height: "100%" }} />
        </View>
      </View>
    </Modal>
  );
}
