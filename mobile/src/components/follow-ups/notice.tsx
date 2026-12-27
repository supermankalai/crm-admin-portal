import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

export const NOTICE_MS = 4_000;

/**
 * A short confirmation over the bottom of the screen that hides after 4 s. Screen readers hear it
 * politely (a live region on Android, an announcement on iOS). Give it a new key for each message.
 */
export function Notice({ text }: { text: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
    const timer = setTimeout(() => setShown(false), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  if (!shown) return null;
  return (
    <View pointerEvents="none" className="absolute inset-x-4 bottom-4">
      <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 rounded-2xl bg-zinc-900 px-4 py-3 dark:bg-zinc-100">
        <Ionicons name="checkmark-circle" size={20} color="#4ade80" />
        <Text className="flex-1 text-base text-white dark:text-zinc-900">{text}</Text>
      </View>
    </View>
  );
}
