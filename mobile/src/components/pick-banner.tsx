import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useWellStyle } from "./neu";

/**
 * A list opened from Quick actions to pick someone or something first ("Pick who to sell a plan
 * to"). Cancel goes back to the plain list by clearing the `pick` parameter.
 */
export function PickBanner({ text }: { text: string }) {
  const router = useRouter();
  const { accent } = useBrand();
  const well = useWellStyle();
  return (
    <View style={well} className="flex-row items-center gap-3 rounded-2xl px-3.5 py-2.5">
      <Ionicons name="hand-left-outline" size={20} color={accent} />
      <Text className="flex-1 text-[15px] font-semibold text-ink">{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel picking" onPress={() => router.setParams({ pick: undefined })} hitSlop={8} className="min-h-11 justify-center px-1">
        <Text className="text-[15px] font-semibold text-muted">Cancel</Text>
      </Pressable>
    </View>
  );
}
