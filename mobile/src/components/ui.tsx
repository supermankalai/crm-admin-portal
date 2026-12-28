import { forwardRef, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, Switch, TextInput, View, type SwitchProps, type TextInputProps } from "react-native";
import { APP_FONT, Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useBrand } from "@/hooks/use-brand";
import { TONES, TOPICS, withAlpha, type Tone, type Topic } from "@/lib/palette";

/**
 * Small, accessible building blocks. Touch targets are at least 48pt, every control has a
 * screen-reader role/label, text uses the system font scale, and colours work in light and dark.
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
  /** What a screen reader says, when the visible label is short ("Mark ready" → "Mark ready: order #1001"). */
  a11yLabel?: string;
  /** A smaller button for inside cards. */
  compact?: boolean;
};

export function Button({ label, onPress, variant = "primary", loading, disabled, icon, accessibilityHint, testID, a11yLabel, compact = false }: ButtonProps) {
  const { brand, onBrand } = useBrand();
  const isDisabled = disabled || loading;
  const styles = {
    primary: { container: "", text: "", bg: brand, fg: onBrand },
    secondary: { container: "border border-zinc-200 bg-white", text: "text-zinc-900", bg: undefined, fg: undefined },
    soft: { container: "bg-zinc-100", text: "text-zinc-900", bg: undefined, fg: undefined },
    ghost: { container: "bg-transparent", text: "text-zinc-700", bg: undefined, fg: undefined },
    danger: { container: "bg-red-100", text: "text-red-700", bg: undefined, fg: undefined },
  }[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      className={`flex-row items-center justify-center gap-2 ${compact ? "min-h-11 rounded-xl px-3.5" : "min-h-[50px] rounded-[14px] px-4"} ${styles.container} ${isDisabled ? "opacity-50" : "active:opacity-80"}`}
      style={styles.bg ? { backgroundColor: styles.bg } : undefined}
    >
      {loading ? <ActivityIndicator color={styles.fg ?? undefined} /> : icon ? <Ionicons name={icon} size={20} color={styles.fg ?? (variant === "danger" ? "#b91c1c" : "#52525b")} /> : null}
      <Text className={`${compact ? "text-sm" : "text-base"} font-bold ${styles.text}`} style={styles.fg ? { color: styles.fg } : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label: string; error?: string; hint?: string; secureToggle?: boolean };

export const TextField = forwardRef<TextInput, FieldProps>(function TextField({ label, error, hint, secureToggle, secureTextEntry, ...props }, ref) {
  const [hidden, setHidden] = useState(!!secureTextEntry);
  return (
    <View className="gap-1.5">
      <Text className="text-[13px] font-medium text-zinc-700">{label}</Text>
      <View className={`min-h-12 flex-row items-center rounded-xl border bg-zinc-100 px-3 ${error ? "border-red-500" : "border-zinc-200"}`}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={hint}
          placeholderTextColor="#a1a1aa"
          className="flex-1 py-3 text-base text-zinc-900"
          secureTextEntry={hidden}
          {...props}
          style={[APP_FONT, props.style]}
        />
        {secureToggle && (
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "Show password" : "Hide password"} onPress={() => setHidden((h) => !h)} hitSlop={12} className="p-1">
            <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={20} color="#71717a" />
          </Pressable>
        )}
      </View>
      {hint && !error ? <Text className="text-xs text-zinc-500">{hint}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-red-600">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" className="rounded-xl bg-red-50 p-3">
      <Text className="text-sm text-red-700">{message}</Text>
    </View>
  );
}

export function Banner({ tone, icon, children }: { tone: "info" | "warning" | "danger"; icon: keyof typeof Ionicons.glyphMap; children: ReactNode }) {
  const style = {
    info: "bg-sky-50 border-sky-200",
    warning: "bg-amber-50 border-amber-200",
    danger: "bg-red-50 border-red-200",
  }[tone];
  const color = { info: "#0369a1", warning: "#b45309", danger: "#b91c1c" }[tone];
  return (
    <View accessibilityRole="alert" className={`flex-row items-start gap-2 border-b px-4 py-2.5 ${style}`}>
      <Ionicons name={icon} size={18} color={color} />
      <Text className="flex-1 text-sm text-zinc-800">{children}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, description, action }: { icon: keyof typeof Ionicons.glyphMap; title: string; description?: string; action?: ReactNode }) {
  const { brand } = useBrand();
  return (
    <View className="items-center gap-3 px-6 py-12">
      <View style={{ backgroundColor: withAlpha(brand, 0.12) }} className="rounded-full p-5">
        <Ionicons name={icon} size={30} color={brand} />
      </View>
      <Text accessibilityRole="header" className="text-center text-lg font-semibold text-zinc-900">
        {title}
      </Text>
      {description ? <Text className="text-center text-base text-zinc-600">{description}</Text> : null}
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
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ opacity }} className={`rounded-lg bg-zinc-200 ${className}`} />;
}

/** Lifted cards cast a soft shadow: the first card over the band, sheets. */
export const LIFT = { shadowColor: "#18181b", shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 4 } as const;

export function Card({ children, className = "", lifted = false }: { children: ReactNode; className?: string; lifted?: boolean }) {
  return (
    <View className={`rounded-2xl bg-white p-4 ${className}`} style={lifted ? LIFT : undefined}>
      {children}
    </View>
  );
}

export function ListRow({ title, subtitle, icon, topic = "neutral", onPress, right, accessibilityHint, destructive }: { title: string; subtitle?: string; icon?: keyof typeof Ionicons.glyphMap; topic?: Topic; onPress?: () => void; right?: ReactNode; accessibilityHint?: string; destructive?: boolean }) {
  const colours = destructive ? { solid: "#dc2626", tint: "#fee2e2" } : TOPICS[topic];
  const content = (
    <View className="min-h-14 flex-row items-center gap-3 px-4 py-3">
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: colours.tint }} className="items-center justify-center">
          <Ionicons name={icon} size={19} color={colours.solid} />
        </View>
      ) : null}
      <View className="flex-1">
        <Text className={`text-base font-medium ${destructive ? "text-red-600" : "text-zinc-900"}`}>{title}</Text>
        {subtitle ? <Text className="text-sm text-zinc-500">{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color="#a1a1aa" /> : null)}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title} accessibilityHint={accessibilityHint} onPress={onPress} className="active:bg-zinc-100">
      {content}
    </Pressable>
  ) : (
    content
  );
}

/**
 * A single-choice row of chips (filters, payment method, location). The chosen chip is in the gym
 * colour; an option with a tone (an outcome, a status) shows that tone instead.
 */
/** `a11yLabel` names the group for screen readers when a card title already labels it on screen. */
export function ChipGroup<T extends string | undefined>({ label, a11yLabel, options, value, onChange }: { label?: string; a11yLabel?: string; options: readonly { value: T; label: string; tone?: Tone }[]; value: T; onChange: (v: T) => void }) {
  const { brand, onBrand } = useBrand();
  return (
    <View className="gap-1.5">
      {label ? <Text className="text-[13px] font-medium text-zinc-700">{label}</Text> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={label ?? a11yLabel} className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          const tone = o.tone ? TONES[o.tone] : null;
          const colours = tone ? (on ? { bg: tone.solid, fg: "#ffffff" } : { bg: tone.bg, fg: tone.fg }) : on ? { bg: brand, fg: onBrand } : null;
          return (
            <Pressable
              key={o.label}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => onChange(o.value)}
              className={`min-h-11 justify-center rounded-full border px-4 ${colours ? "" : "border-zinc-200 bg-white"}`}
              style={colours ? { backgroundColor: colours.bg, borderColor: colours.bg } : undefined}
            >
              <Text className={on ? "font-bold" : "font-medium text-zinc-800"} style={colours ? { color: colours.fg } : undefined}>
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
  const { brand } = useBrand();
  return <Switch trackColor={{ false: "#d4d4d8", true: brand }} thumbColor="#ffffff" ios_backgroundColor="#d4d4d8" {...props} />;
}
