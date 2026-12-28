import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { avatarColors, initials, TOPICS, type Topic } from "@/lib/palette";

type IconName = keyof typeof Ionicons.glyphMap;

/** A rounded square with a white icon on a solid topic colour (or the given colours). */
export function IconSquare({ icon, topic = "neutral", color, background, size = 36 }: { icon: IconName; topic?: Topic; color?: string; background?: string; size?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.32), backgroundColor: background ?? TOPICS[topic].solid }}
      className="items-center justify-center"
    >
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={color ?? "#ffffff"} />
    </View>
  );
}

/** A section title with its topic's icon square and an optional link on the right. */
export function SectionHeading({ icon, topic = "neutral", title, action, color }: { icon: IconName; topic?: Topic; title: string; action?: { label: string; onPress: () => void }; color?: string }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <IconSquare icon={icon} topic={topic} background={color} size={28} />
      <Text accessibilityRole="header" className="flex-1 text-[17px] font-bold text-zinc-900">
        {title}
      </Text>
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={12} className="min-h-11 justify-center">
          <Text className="text-sm font-semibold text-zinc-600">{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A circle with a person's initials, in a pastel pair picked from the name. */
export function InitialsAvatar({ name, size = 44 }: { name: string; size?: number }) {
  const { bg, fg } = avatarColors(name);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg }}
      className="items-center justify-center"
    >
      <Text style={{ color: fg, fontSize: Math.round(size * 0.36), fontWeight: "700" }}>{initials(name)}</Text>
    </View>
  );
}

/** A number on its topic tint. With an action the whole tile is one button. */
export function StatTile({ icon, topic, value, label, sub, onPress, accessibilityHint }: { icon: IconName; topic: Topic; value: string; label: string; sub?: string; onPress?: () => void; accessibilityHint?: string }) {
  const content = (
    <View style={{ backgroundColor: TOPICS[topic].tint, borderRadius: 18 }} className="min-h-[132px] flex-1 gap-2 p-3.5">
      <View className="flex-row items-center justify-between">
        <IconSquare icon={icon} topic={topic} />
        {onPress ? <Ionicons name="chevron-forward" size={18} color="#52525B" /> : null}
      </View>
      <Text className="text-[28px] font-bold text-zinc-900">{value}</Text>
      <View>
        <Text className="text-[13px] font-medium text-zinc-700">{label}</Text>
        {sub ? <Text className="text-xs text-zinc-600">{sub}</Text> : null}
      </View>
    </View>
  );
  if (!onPress) return <View className="flex-1">{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label}${sub ? `, ${sub}` : ""}`}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      className="flex-1 active:opacity-80"
    >
      {content}
    </Pressable>
  );
}

/** Two tiles side by side. */
export function TileRow({ children }: { children: ReactNode }) {
  return <View className="flex-row gap-3">{children}</View>;
}
