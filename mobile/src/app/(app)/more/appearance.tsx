import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/text";
import { useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { setTheme, useTheme } from "@/lib/theme";
import type { ThemeName } from "@/lib/tokens";

const OPTIONS: { value: ThemeName; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: "dark", label: "Dark", icon: "moon-outline" },
  { value: "light", label: "Light", icon: "sunny-outline" },
];

/** Dark or Light for this phone. The change shows at once and is remembered. */
export default function AppearanceScreen() {
  const t = useTheme();
  const { fill, onFill } = useBrand();
  const card = useCardStyle();
  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-3 p-4">
      <View accessibilityRole="radiogroup" accessibilityLabel="Appearance" className="overflow-hidden rounded-[22px] bg-card" style={card}>
        {OPTIONS.map((o, i) => {
          const on = t.name === o.value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ checked: on, selected: on }}
              onPress={() => void setTheme(o.value)}
              className={`min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-subtle ${i > 0 ? "border-t border-line" : ""}`}
            >
              <View style={{ width: 36, height: 36, borderRadius: 12 }} className="items-center justify-center bg-subtle">
                <Ionicons name={o.icon} size={19} color={t.ink} />
              </View>
              <Text className="flex-1 text-base font-semibold text-ink">{o.label}</Text>
              {on ? (
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: fill }} className="items-center justify-center">
                  <Ionicons name="checkmark" size={16} color={onFill} />
                </View>
              ) : (
                <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: t.muted }} />
              )}
            </Pressable>
          );
        })}
      </View>
      <Text className="px-1 text-[13px] text-muted">Saved on this phone.</Text>
    </ScrollView>
  );
}
