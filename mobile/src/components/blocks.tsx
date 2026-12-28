import { Children, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useBrand } from "@/hooks/use-brand";
import { avatarColors, initials, TOPICS, withAlpha, type Topic } from "@/lib/palette";
import { LIFT } from "./ui";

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
export function SectionHeading({ icon, topic = "neutral", title, action, color, right }: { icon: IconName; topic?: Topic; title: string; action?: { label: string; onPress: () => void }; color?: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <IconSquare icon={icon} topic={topic} background={color} size={28} />
      <Text accessibilityRole="header" className="flex-1 text-[17px] font-bold text-zinc-900">
        {title}
      </Text>
      {right}
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={12} className="min-h-11 justify-center">
          <Text className="text-sm font-semibold text-zinc-600">{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A titled group: the heading, then its rows on one white card with hairlines between them. */
export function Section({ icon, topic = "neutral", title, action, right, children }: { icon: IconName; topic?: Topic; title: string; action?: { label: string; onPress: () => void }; right?: ReactNode; children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View className="gap-2.5">
      <SectionHeading icon={icon} topic={topic} title={title} action={action} right={right} />
      <View className="overflow-hidden rounded-2xl bg-white">
        {rows.map((row, i) => (
          <View key={i} className={i > 0 ? "border-t border-zinc-100" : ""}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/** A white card of form fields under a coloured heading. */
export function FormCard({ icon, topic = "neutral", title, children, lifted = false }: { icon: IconName; topic?: Topic; title: string; children: ReactNode; lifted?: boolean }) {
  return (
    <View className="gap-3.5 rounded-[18px] bg-white p-4" style={lifted ? LIFT : undefined}>
      <SectionHeading icon={icon} topic={topic} title={title} />
      {children}
    </View>
  );
}

/** A single choice as tick cards (plans, packs): title, an optional line under it and a price. */
export function ChoiceCards<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; title: string; sub?: string; right?: string }[]; value: T; onChange: (v: T) => void }) {
  const { brand, onBrand } = useBrand();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={[o.title, o.right, o.sub].filter(Boolean).join(", ")}
            accessibilityState={{ selected: on, checked: on }}
            onPress={() => onChange(o.value)}
            className="min-h-14 flex-row items-center gap-3 rounded-[14px] px-3.5 py-2.5"
            style={{ borderWidth: on ? 2 : 1, borderColor: on ? brand : "#e4e4e7", backgroundColor: on ? withAlpha(brand, 0.08) : "#ffffff" }}
          >
            <View style={on ? { width: 20, height: 20, borderRadius: 10, backgroundColor: brand } : { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#a1a1aa" }} className="items-center justify-center">
              {on ? <Ionicons name="checkmark" size={14} color={onBrand} /> : null}
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] font-bold text-zinc-900">{o.title}</Text>
              {o.sub ? <Text className="text-[13px] text-zinc-600">{o.sub}</Text> : null}
            </View>
            {o.right ? <Text className="text-[15px] font-bold text-zinc-900">{o.right}</Text> : null}
          </Pressable>
        );
      })}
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

/** A sideways-scrolling row of single-choice filter chips; a dot can say what each status looks like. */
export function FilterChips<T extends string | undefined>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string; dot?: string }[]; value: T; onChange: (v: T) => void }) {
  const { brand, onBrand } = useBrand();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label} contentContainerClassName="gap-2 px-4">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.label}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, checked: on }}
            onPress={() => onChange(o.value)}
            className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-4 ${on ? "" : "border-zinc-200 bg-white"}`}
            style={on ? { backgroundColor: brand, borderColor: brand } : undefined}
          >
            {o.dot && !on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: o.dot }} /> : null}
            <Text className={on ? "text-sm font-bold" : "text-sm font-medium text-zinc-700"} style={on ? { color: onBrand } : undefined}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A lifted white strip of two or three numbers (visits, days left), usually over the band. */
export function StatStrip({ children }: { children: ReactNode }) {
  return (
    <View style={LIFT} className="flex-row rounded-[20px] bg-white px-1.5 py-3.5">
      {children}
    </View>
  );
}

/** One number in a StatStrip; the middle one gets dividers. */
export function Stat({ value, label, divider = false }: { value: string; label: string; divider?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} className={`flex-1 items-center gap-0.5 px-1 ${divider ? "border-x border-zinc-100" : ""}`}>
      <Text className="text-[22px] font-bold text-zinc-900">{value}</Text>
      <Text className="text-center text-xs text-zinc-600">{label}</Text>
    </View>
  );
}
