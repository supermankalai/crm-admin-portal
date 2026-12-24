import { Modal, Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui";

/** A locked clip: Studio comes with a longer plan at the gym. The button opens the Renew sheet. */
export function LockedSheet({ open, gymName, onUpgrade, onClose }: { open: boolean; gymName: string; onUpgrade: () => void; onClose: () => void }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-black/50" />
      <View className="items-center gap-3 rounded-t-3xl bg-zinc-900 p-6 pb-10">
        <View className="h-12 w-12 items-center justify-center rounded-full bg-amber-400/20">
          <Ionicons name="lock-closed" size={22} color="#fbbf24" />
        </View>
        <Text accessibilityRole="header" className="text-center text-lg font-semibold text-white">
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
