import { View } from "react-native";
import { Text } from "@/components/text";
import { useTheme } from "@/lib/theme";
import { toneColours, type Tone } from "@/lib/tones";

/** A small label. Colour is never the only signal: the text says the state. */
export function StatusChip({ label, tone, dot = false }: { label: string; tone: Tone; dot?: boolean }) {
  const { bg, fg } = toneColours(tone, useTheme());
  return (
    <View className="flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1" style={{ backgroundColor: bg }}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg }} /> : null}
      <Text className="text-xs font-semibold" style={{ color: fg }}>
        {label}
      </Text>
    </View>
  );
}

export const MEMBERSHIP_STATE: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "green" },
  frozen: { label: "Frozen", tone: "sky" },
  upcoming: { label: "Starts soon", tone: "sky" },
  expired: { label: "Expired", tone: "red" },
  cancelled: { label: "Cancelled", tone: "zinc" },
};
