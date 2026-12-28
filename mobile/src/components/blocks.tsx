import { Children, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { initials, type Topic } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { toneColours, type Tone } from "@/lib/tones";
import { CountUp, PressScale } from "./motion";
import { useCardStyle } from "./ui";

type IconName = keyof typeof Ionicons.glyphMap;

/** A neutral rounded square with an icon; a tone (good, attention, problem) tints it softly. */
export function IconSquare({ icon, tone, color, size = 36 }: { icon: IconName; tone?: Tone; /** Icon colour, when it carries meaning. */ color?: string; size?: number; /** @deprecated Icons are neutral now. */ topic?: Topic; /** @deprecated Icons are neutral now. */ background?: string }) {
  const t = useTheme();
  const toned = tone ? toneColours(tone, t) : null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size >= 36 ? 14 : Math.round(size * 0.36), ...(toned ? { backgroundColor: toned.bg } : null) }}
      className={`items-center justify-center ${toned ? "" : "bg-subtle"}`}
    >
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={color ?? toned?.fg ?? t.ink} />
    </View>
  );
}

/** A section title (18, extra bold) with an optional link in the gym colour on the right. */
export function SectionHeading({ title, action, right }: { title: string; action?: { label: string; onPress: () => void }; right?: ReactNode; /** @deprecated Headings have no icon now. */ icon?: IconName; /** @deprecated */ topic?: Topic; /** @deprecated */ color?: string }) {
  const { accent } = useBrand();
  return (
    <View className="flex-row items-center gap-2.5">
      <Text accessibilityRole="header" className="flex-1 text-lg font-extrabold text-ink">
        {title}
      </Text>
      {right}
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={12} className="min-h-11 justify-center">
          <Text className="text-sm font-bold" style={{ color: accent }}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A titled group: the heading, then its rows on one card with hairlines between them. */
export function Section({ title, action, right, children }: { title: string; action?: { label: string; onPress: () => void }; right?: ReactNode; children: ReactNode; /** @deprecated */ icon?: IconName; /** @deprecated */ topic?: Topic }) {
  const rows = Children.toArray(children);
  const card = useCardStyle();
  return (
    <View className="gap-2.5">
      <SectionHeading title={title} action={action} right={right} />
      <View className="overflow-hidden rounded-[22px] bg-card" style={card}>
        {rows.map((row, i) => (
          <View key={i} className={i > 0 ? "border-t border-line" : ""}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/** A card of form fields under a heading. */
export function FormCard({ title, children }: { title: string; children: ReactNode; /** @deprecated */ icon?: IconName; /** @deprecated */ topic?: Topic; /** @deprecated */ lifted?: boolean }) {
  const card = useCardStyle();
  return (
    <View className="gap-3.5 rounded-[22px] bg-card p-4" style={card}>
      <SectionHeading title={title} />
      {children}
    </View>
  );
}

/** A single choice as tick cards (plans, packs): title, an optional line under it and a price. */
export function ChoiceCards<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; title: string; sub?: string; right?: string }[]; value: T; onChange: (v: T) => void }) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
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
            className="min-h-14 flex-row items-center gap-3 rounded-2xl bg-card px-3.5 py-2.5"
            style={{ borderWidth: on ? 2 : 1, borderColor: on ? fill : t.line }}
          >
            <View style={on ? { width: 20, height: 20, borderRadius: 10, backgroundColor: fill } : { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: t.muted }} className="items-center justify-center">
              {on ? <Ionicons name="checkmark" size={14} color={onFill} /> : null}
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] font-bold text-ink">{o.title}</Text>
              {o.sub ? <Text className="text-[13px] text-muted">{o.sub}</Text> : null}
            </View>
            {o.right ? <Text className="text-[15px] font-bold tabular-nums text-ink">{o.right}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A circle with a person's initials. */
export function InitialsAvatar({ name, size = 44 }: { name: string; size?: number }) {
  const t = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2 }}
      className="items-center justify-center bg-subtle"
    >
      <Text style={{ color: t.ink, fontSize: Math.round(size * 0.36), fontWeight: "700" }}>{initials(name)}</Text>
    </View>
  );
}

export type StatCell = {
  icon: IconName;
  value: string;
  label: string;
  sub?: string;
  /** Colours the line under the number, only when it means something. */
  subTone?: "good" | "warn" | "bad";
  onPress?: () => void;
  accessibilityHint?: string;
  /** Counts the number up the first time it shows in a session. */
  countUp?: { value: number; format: (n: number) => string; playKey: string };
};

/** One cell of a StatGrid: icon and label, a big number, a short line under it. */
function StatGridCell({ cell }: { cell: StatCell }) {
  const t = useTheme();
  const label = `${cell.value} ${cell.label}${cell.sub ? `, ${cell.sub}` : ""}`;
  const number = "text-[32px] font-extrabold leading-[38px] tabular-nums text-ink";
  const content = (
    <View className="gap-1.5 p-4">
      <View className="flex-row items-center gap-1.5">
        <Ionicons name={cell.icon} size={16} color={t.muted} />
        <Text numberOfLines={1} className="shrink text-[13px] font-medium text-muted">
          {cell.label}
        </Text>
        {cell.onPress ? <Ionicons name="chevron-forward" size={14} color={t.muted} /> : null}
      </View>
      {cell.countUp ? <CountUp value={cell.countUp.value} format={cell.countUp.format} playKey={cell.countUp.playKey} className={number} /> : <Text className={number}>{cell.value}</Text>}
      {cell.sub ? (
        <Text numberOfLines={1} className="text-xs font-medium" style={{ color: cell.subTone ? t[cell.subTone] : t.muted }}>
          {cell.sub}
        </Text>
      ) : null}
    </View>
  );
  if (!cell.onPress) {
    return (
      <View accessible accessibilityLabel={label} className="flex-1">
        {content}
      </View>
    );
  }
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={label} accessibilityHint={cell.accessibilityHint} onPress={cell.onPress} className="flex-1 active:bg-subtle">
      {content}
    </PressScale>
  );
}

/** Numbers that belong together, two to a row in one card, split by hairlines (board A). */
export function StatGrid({ cells }: { cells: StatCell[] }) {
  const card = useCardStyle();
  const rows: StatCell[][] = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
  return (
    <View className="overflow-hidden rounded-[22px] bg-card" style={card}>
      {rows.map((row, r) => (
        <View key={r} className={`flex-row ${r > 0 ? "border-t border-line" : ""}`}>
          {row.map((cell, c) => (
            <View key={cell.label} className={`flex-1 ${c > 0 ? "border-l border-line" : ""}`}>
              <StatGridCell cell={cell} />
            </View>
          ))}
          {row.length === 1 && cells.length > 1 ? <View className="flex-1 border-l border-line" /> : null}
        </View>
      ))}
    </View>
  );
}

/** @deprecated Use StatGrid. One number in its own card. */
export function StatTile({ icon, value, label, sub, onPress, accessibilityHint }: { icon: IconName; topic: Topic; value: string; label: string; sub?: string; onPress?: () => void; accessibilityHint?: string }) {
  return (
    <View className="flex-1">
      <StatGrid cells={[{ icon, value, label, sub, onPress, accessibilityHint }]} />
    </View>
  );
}

/** @deprecated Use StatGrid. Two tiles side by side. */
export function TileRow({ children }: { children: ReactNode }) {
  return <View className="flex-row gap-3">{children}</View>;
}

/** A sideways-scrolling row of single-choice filter chips; a dot can say what each status looks like. */
export function FilterChips<T extends string | undefined>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string; dot?: string }[]; value: T; onChange: (v: T) => void }) {
  const { fill, onFill } = useBrand();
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
            className={`min-h-11 flex-row items-center gap-1.5 rounded-full px-4 ${on ? "" : "border border-line bg-card"}`}
            style={on ? { backgroundColor: fill } : undefined}
          >
            {o.dot && !on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: o.dot }} /> : null}
            <Text className={on ? "text-sm font-bold" : "text-sm font-medium text-ink"} style={on ? { color: onFill } : undefined}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A strip of two or three numbers (visits, days left) on one card. */
export function StatStrip({ children }: { children: ReactNode }) {
  const card = useCardStyle();
  return (
    <View style={card} className="flex-row rounded-[22px] bg-card px-1.5 py-3.5">
      {children}
    </View>
  );
}

/** One number in a StatStrip; the middle one gets dividers. */
export function Stat({ value, label, divider = false }: { value: string; label: string; divider?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} className={`flex-1 items-center gap-0.5 px-1 ${divider ? "border-x border-line" : ""}`}>
      <Text className="text-[22px] font-extrabold tabular-nums text-ink">{value}</Text>
      <Text className="text-center text-xs text-muted">{label}</Text>
    </View>
  );
}
