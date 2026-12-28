import { forwardRef, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, Switch, TextInput, View, type SwitchProps, type TextInputProps, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { APP_FONT, Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { onColor } from "@/lib/colors";
import { withAlpha, type Topic } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { toneColours, type Tone } from "@/lib/tones";
import { PressScale } from "./motion";

/**
 * Small, accessible building blocks in the calm look. Touch targets are at least 44pt, every
 * control has a screen-reader role/label, text uses the system font scale, and every colour comes
 * from the theme (Dark or Light) or the gym colour made readable for it (useBrand).
 */

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "soft" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  accessibilityHint?: string;
  testID?: string;
  /** What a screen reader says, when the visible label is short ("Mark ready" → "Mark ready: order 1001"). */
  a11yLabel?: string;
  /** A smaller button for inside cards. */
  compact?: boolean;
};

/** Primary: a pill in the gym colour. Secondary: a card with a hairline. Danger: soft red. */
export function Button({ label, onPress, variant = "primary", loading, disabled, icon, accessibilityHint, testID, a11yLabel, compact = false }: ButtonProps) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  const isDisabled = disabled || loading;
  const look = {
    primary: { className: "", bg: fill, fg: onFill },
    secondary: { className: "border border-line bg-card", bg: undefined, fg: t.ink },
    soft: { className: "bg-subtle", bg: undefined, fg: t.ink },
    ghost: { className: "bg-transparent", bg: undefined, fg: t.ink },
    danger: { className: "bg-bad-soft", bg: undefined, fg: t.bad },
  }[variant];
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      className={`flex-row items-center justify-center gap-2 rounded-full ${compact ? "min-h-11 px-4" : "min-h-[52px] px-5"} ${look.className} ${isDisabled ? "opacity-50" : ""}`}
      style={look.bg ? { backgroundColor: look.bg } : undefined}
    >
      {loading ? <ActivityIndicator color={look.fg} /> : icon ? <Ionicons name={icon} size={compact ? 18 : 20} color={look.fg} /> : null}
      <Text className={`${compact ? "text-sm" : "text-base"} font-bold`} style={{ color: look.fg }}>
        {label}
      </Text>
    </PressScale>
  );
}

type FieldProps = TextInputProps & { label: string; error?: string; hint?: string; secureToggle?: boolean };

export const TextField = forwardRef<TextInput, FieldProps>(function TextField({ label, error, hint, secureToggle, secureTextEntry, ...props }, ref) {
  const [hidden, setHidden] = useState(!!secureTextEntry);
  const t = useTheme();
  const { accent } = useBrand();
  return (
    <View className="gap-1.5">
      <Text className="text-[13px] font-medium text-muted">{label}</Text>
      <View className={`min-h-12 flex-row items-center rounded-2xl border bg-subtle px-3.5 ${error ? "border-bad" : "border-line"}`}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={hint}
          placeholderTextColor={t.muted}
          selectionColor={accent}
          keyboardAppearance={t.name}
          className="flex-1 py-3 text-base text-ink"
          secureTextEntry={hidden}
          {...props}
          style={[APP_FONT, props.style]}
        />
        {secureToggle && (
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "Show password" : "Hide password"} onPress={() => setHidden((h) => !h)} hitSlop={12} className="p-1">
            <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={20} color={t.muted} />
          </Pressable>
        )}
      </View>
      {hint && !error ? <Text className="text-xs text-muted">{hint}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-bad">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" className="rounded-2xl bg-bad-soft p-3.5">
      <Text className="text-sm text-bad">{message}</Text>
    </View>
  );
}

/** A note across the top of a screen (offline, read-only, paused); `inline` inside padded content. */
export function Banner({ tone, icon, children, inline = false }: { tone: "info" | "warning" | "danger"; icon: keyof typeof Ionicons.glyphMap; children: ReactNode; inline?: boolean }) {
  const t = useTheme();
  const look = { info: { className: "bg-subtle", icon: t.muted }, warning: { className: "bg-warn-soft", icon: t.warn }, danger: { className: "bg-bad-soft", icon: t.bad } }[tone];
  return (
    <View accessibilityRole="alert" className={`${inline ? "" : "mx-4 mt-2 "}flex-row items-start gap-2.5 rounded-2xl px-3.5 py-3 ${look.className}`}>
      <Ionicons name={icon} size={18} color={look.icon} />
      <Text className="flex-1 text-sm text-ink">{children}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, description, action }: { icon: keyof typeof Ionicons.glyphMap; title: string; description?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View className="items-center gap-3 px-6 py-12">
      <View className="rounded-full bg-subtle p-5">
        <Ionicons name={icon} size={30} color={t.muted} />
      </View>
      <Text accessibilityRole="header" className="text-center text-lg font-bold text-ink">
        {title}
      </Text>
      {description ? <Text className="text-center text-base text-muted">{description}</Text> : null}
      {action}
    </View>
  );
}

/** A pulsing placeholder block while data loads. */
export function Skeleton({ className = "h-5 w-full" }: { className?: string }) {
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ opacity }} className={`rounded-lg bg-subtle ${className}`} />;
}

/** How a card sits on the page: a hairline border on Dark, a very soft two-layer shadow on Light. */
export function useCardStyle(): ViewStyle {
  const t = useTheme();
  return t.name === "dark" ? { borderWidth: 1, borderColor: t.line } : { boxShadow: "0 1px 2px rgba(23,23,26,0.04), 0 8px 24px rgba(23,23,26,0.06)" };
}

export const LIFT = { shadowColor: "#18181b", shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 4 } as const; // @deprecated: use useCardStyle()

export function Card({ children, className = "", testID }: { children: ReactNode; className?: string; testID?: string; /** @deprecated Every card sits the same way now. */ lifted?: boolean }) {
  const card = useCardStyle();
  return (
    <View testID={testID} className={`rounded-[22px] bg-card p-4 ${className}`} style={card}>
      {children}
    </View>
  );
}

export function ListRow({ title, subtitle, icon, onPress, right, accessibilityHint, destructive }: { title: string; subtitle?: string; icon?: keyof typeof Ionicons.glyphMap; /** @deprecated Icons are neutral now. */ topic?: Topic; onPress?: () => void; right?: ReactNode; accessibilityHint?: string; destructive?: boolean }) {
  const t = useTheme();
  const content = (
    <View className="min-h-14 flex-row items-center gap-3 px-4 py-3">
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: 12 }} className={`items-center justify-center ${destructive ? "bg-bad-soft" : "bg-subtle"}`}>
          <Ionicons name={icon} size={19} color={destructive ? t.bad : t.ink} />
        </View>
      ) : null}
      <View className="flex-1">
        <Text className={`text-base font-semibold ${destructive ? "text-bad" : "text-ink"}`}>{title}</Text>
        {subtitle ? <Text className="text-sm text-muted">{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={t.muted} /> : null)}
    </View>
  );
  return onPress ? (
    <PressScale accessibilityRole="button" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title} accessibilityHint={accessibilityHint} onPress={onPress} className="active:bg-subtle">
      {content}
    </PressScale>
  ) : (
    content
  );
}

/**
 * A single-choice row of chips (filters, payment method, location). The chosen chip is in the gym
 * colour; an option with a tone (an outcome, a status) shows that tone instead.
 * `a11yLabel` names the group for screen readers when a card title already labels it on screen.
 */
export function ChipGroup<T extends string | undefined>({ label, a11yLabel, options, value, onChange }: { label?: string; a11yLabel?: string; options: readonly { value: T; label: string; tone?: Tone }[]; value: T; onChange: (v: T) => void }) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  return (
    <View className="gap-1.5">
      {label ? <Text className="text-[13px] font-medium text-muted">{label}</Text> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={label ?? a11yLabel} className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          const tone = o.tone ? toneColours(o.tone, t) : null;
          const colours = tone ? (on ? { bg: tone.solid, fg: onColor(tone.solid) } : { bg: tone.bg, fg: tone.fg }) : on ? { bg: fill, fg: onFill } : null;
          return (
            <Pressable
              key={o.label}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => onChange(o.value)}
              className={`min-h-11 justify-center rounded-full px-4 ${colours ? "" : "border border-line bg-card"}`}
              style={colours ? { backgroundColor: colours.bg } : undefined}
            >
              <Text className={on ? "font-bold" : "font-medium text-ink"} style={colours ? { color: colours.fg } : undefined}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** An on/off switch in the gym colour. */
export function BrandSwitch(props: SwitchProps) {
  const { fill } = useBrand();
  const t = useTheme();
  const off = withAlpha(t.muted, 0.45);
  return <Switch trackColor={{ false: off, true: fill }} thumbColor={t.name === "dark" ? t.ink : t.card} ios_backgroundColor={off} {...props} />;
}
