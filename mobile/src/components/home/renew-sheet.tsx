import { Linking, Modal, Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui";
import { useSession } from "@/hooks/use-session";

/** How to renew: at the front desk for now (online payment comes later). Shows the gym's phone and address. */
export function RenewSheet({ open, hasPlan, onClose }: { open: boolean; hasPlan: boolean; onClose: () => void }) {
  const { gym } = useSession();
  const phone = gym?.phone ?? null;
  const address = gym?.address ?? null;
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-black/40" />
      <View className="gap-3 rounded-t-3xl bg-white p-5 pb-10 dark:bg-zinc-900">
        <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {hasPlan ? "Renew your plan" : "Join a plan"}
        </Text>
        <Text className="text-base text-zinc-600 dark:text-zinc-400">
          {hasPlan ? `Renew at the front desk of ${gym?.name ?? "your gym"} to keep training.` : `Ask at the front desk of ${gym?.name ?? "your gym"} to choose a plan.`}
        </Text>
        {phone ? (
          <Pressable accessibilityRole="link" accessibilityHint="Calls the gym" onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`)} className="min-h-11 flex-row items-center gap-3">
            <Ionicons name="call-outline" size={20} color="#71717a" />
            <Text className="text-base font-medium text-zinc-900 dark:text-zinc-50">{phone}</Text>
          </Pressable>
        ) : null}
        {address ? (
          <View className="flex-row items-start gap-3">
            <Ionicons name="location-outline" size={20} color="#71717a" />
            <Text className="flex-1 text-base text-zinc-700 dark:text-zinc-300">{address}</Text>
          </View>
        ) : null}
        <Button label="Close" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}
