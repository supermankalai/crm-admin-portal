import { Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui";
import { useTheme } from "@/lib/theme";

/** A locked clip: Studio comes with a longer plan at the gym. The button opens the Renew sheet. */
export function LockedSheet({ open, gymName, onUpgrade, onClose }: { open: boolean; gymName: string; onUpgrade: () => void; onClose: () => void }) {
  const t = useTheme();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-scrim" />
      <View className="items-center gap-3 rounded-t-[28px] bg-card p-6 pb-10">
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="-mt-2 mb-1 h-1 w-10 self-center rounded-full bg-subtle" />
        <View className="h-14 w-14 items-center justify-center rounded-2xl bg-subtle">
          <Ionicons name="lock-closed" size={26} color={t.ink} />
        </View>
        <Text accessibilityRole="header" className="text-center text-[22px] font-extrabold text-ink">
          Included with longer plans at {gymName}
        </Text>
        <View className="w-full gap-2">
          <Button label="Upgrade my gym plan" onPress={onUpgrade} />
          <Button label="Not now" variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
