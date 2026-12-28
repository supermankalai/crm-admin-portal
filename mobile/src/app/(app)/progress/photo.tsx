import { ActivityIndicator, Alert, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { usePreventScreenCapture } from "expo-screen-capture";
import { PressScale } from "@/components/motion";
import { Text } from "@/components/text";
import { EmptyState } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { absoluteUrl } from "@/lib/config";
import { errorMessage } from "@/lib/errors";
import { useDeletePhoto, useMemberProgress } from "@/lib/fitness-queries";
import { date } from "@/lib/format";
import { TOKENS } from "@/lib/tokens";

/** The viewer is always black, so its controls use the Dark colours whichever theme is chosen. */
const DARK = TOKENS.dark;

/** One progress photo, full size. Screenshots are blocked; the image is kept in memory only. */
export default function PhotoViewer() {
  usePreventScreenCapture();
  const { id, takenOn } = useLocalSearchParams<{ id: string; takenOn: string }>();
  const router = useRouter();
  const online = useOnline();
  const q = useMemberProgress();
  const remove = useDeletePhoto();
  const photo = q.data?.photos.find((p) => p.id === id);
  if (!photo) return <EmptyState icon="image-outline" title={q.isPending ? "Loading…" : "Photo not found"} />;

  const confirmDelete = () =>
    Alert.alert("Delete this photo?", "It's removed from the gym's systems too.", [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate(photo.id, { onSuccess: () => router.back() }) },
    ]);

  return (
    <View className="flex-1 gap-4 bg-black p-4">
      <Image
        source={{ uri: absoluteUrl(photo.url)! }}
        style={{ flex: 1 }}
        contentFit="contain"
        cachePolicy="memory"
        accessibilityLabel={`Progress photo from ${date(takenOn)}`}
        accessibilityIgnoresInvertColors
      />
      {remove.error ? (
        <View accessibilityRole="alert" style={{ backgroundColor: DARK.badSoft }} className="rounded-2xl p-3.5">
          <Text style={{ color: DARK.bad }} className="text-sm">
            {errorMessage(remove.error)}
          </Text>
        </View>
      ) : null}
      <PressScale
        accessibilityRole="button"
        accessibilityLabel="Delete photo"
        accessibilityState={{ disabled: !online || remove.isPending, busy: remove.isPending }}
        disabled={!online || remove.isPending}
        onPress={confirmDelete}
        style={{ backgroundColor: DARK.badSoft }}
        className={`min-h-[52px] flex-row items-center justify-center gap-2 rounded-full px-5 ${!online || remove.isPending ? "opacity-50" : ""}`}
      >
        {remove.isPending ? <ActivityIndicator color={DARK.bad} /> : <Ionicons name="trash-outline" size={20} color={DARK.bad} />}
        <Text className="text-base font-bold" style={{ color: DARK.bad }}>
          Delete photo
        </Text>
      </PressScale>
    </View>
  );
}
