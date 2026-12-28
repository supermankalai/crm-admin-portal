import type { ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { APP_FONT, Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { onColor } from "@/lib/colors";
import { withAlpha } from "@/lib/palette";
import { leaveGym } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { GymLogo, ROLE_LABEL } from "./gym-header";
import { PressScale } from "./motion";
import { Button } from "./ui";

/**
 * The top of the app's screens, in the calm look: everything sits on the page colour. The names
 * (Band…) are from the old gym-coloured band; screens keep calling them.
 */

/** @deprecated The first card no longer overlaps the header. */
export const OVERLAP = 0;

/** @deprecated Decoration from the old band; the sign-in screens stop using it. */
export function Rings({ color }: { color: string }) {
  const ring = withAlpha(color, 0.08);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="absolute inset-0">
      <View style={{ position: "absolute", width: 220, height: 220, borderRadius: 110, borderWidth: 28, borderColor: ring, top: -90, right: -70 }} />
      <View style={{ position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 18, borderColor: ring, top: 40, right: 110 }} />
    </View>
  );
}

/**
 * A tab screen's header: the gym monogram (or `avatar`, the member's own picture) with the gym and
 * role (tap to switch gym when there is more than one), round buttons on the right, then an optional
 * line above the title (the date), the title itself, and optional controls or numbers under it (`hero`).
 */
export function BandHeader({ title, right, hero, kicker, avatar }: { title: string; right?: ReactNode; hero?: ReactNode; kicker?: string; avatar?: ReactNode; /** @deprecated */ overlap?: boolean }) {
  const { gym, gyms } = useSession();
  const t = useTheme();
  const router = useRouter();
  if (!gym) return null;
  const canSwitch = gyms.filter((g) => g.appAccess.allowed).length > 1;
  return (
    <View className="px-4 pb-1 pt-3">
      <View className="flex-row items-center gap-3">
        {avatar}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${gym.name}, ${ROLE_LABEL[gym.role]}${canSwitch ? ". Switch gym" : ""}`}
          disabled={!canSwitch}
          onPress={async () => {
            await leaveGym();
            router.replace("/select-gym");
          }}
          className="min-h-11 flex-1 flex-row items-center gap-3"
        >
          {avatar ? null : <GymLogo name={gym.name} logoUrl={gym.logoUrl} brandColor={gym.brandColor} size={44} round />}
          <View className="flex-1">
            <View className="flex-row items-center gap-1.5">
              <Text numberOfLines={1} className="shrink text-[15px] font-semibold text-ink">
                {gym.name}
              </Text>
              {canSwitch ? <Ionicons name="swap-horizontal" size={14} color={t.muted} /> : null}
            </View>
            <Text numberOfLines={1} className="text-[13px] text-muted">
              {ROLE_LABEL[gym.role]}
            </Text>
          </View>
        </Pressable>
        {right ? <View className="flex-row items-center gap-2">{right}</View> : null}
      </View>
      <View className="mt-5">
        {kicker ? <Text className="text-sm font-medium text-muted">{kicker}</Text> : null}
        <Text accessibilityRole="header" numberOfLines={2} className="text-[28px] font-extrabold leading-[34px] tracking-[-0.56px] text-ink">
          {title}
        </Text>
      </View>
      {hero ? <View className="mt-4">{hero}</View> : null}
    </View>
  );
}

/** A round 44pt button for the header (add, close, filters), with an optional unread count. */
export function BandButton({ icon, label, onPress, accessibilityHint, count = 0 }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; accessibilityHint?: string; count?: number }) {
  const t = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      hitSlop={6}
      style={{ width: 44, height: 44, borderRadius: 22 }}
      className="items-center justify-center border border-line bg-card"
    >
      <Ionicons name={icon} size={21} color={t.ink} />
      {count > 0 ? (
        <View style={{ position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.badge }} className="items-center justify-center px-1">
          <Text style={{ color: onColor(t.badge), fontSize: 11, fontWeight: "700" }}>{count > 99 ? "99+" : count}</Text>
        </View>
      ) : null}
    </PressScale>
  );
}

/**
 * Content at the top of a stack screen, under its (page-coloured) header: a summary or a search
 * field.
 */
export function BandTail({ children }: { children?: ReactNode; /** @deprecated */ overlap?: boolean }) {
  if (!children) return null;
  return <View className="px-4 pb-1 pt-1">{children}</View>;
}

/** The main action at the top of a screen ("Add product"). */
export function BandAction({ label, icon, onPress, disabled }: { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; disabled?: boolean }) {
  return <Button label={label} icon={icon} onPress={onPress} disabled={disabled} />;
}

/** A search field at the top of a screen. */
export function BandSearch({ label, value, onChangeText, placeholder }: { label: string; value: string; onChangeText: (v: string) => void; placeholder?: string }) {
  const t = useTheme();
  const { accent } = useBrand();
  return (
    <View className="h-12 flex-row items-center gap-2.5 rounded-2xl border border-line bg-card px-3.5">
      <Ionicons name="search" size={18} color={t.muted} />
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.muted}
        selectionColor={accent}
        keyboardAppearance={t.name}
        autoCorrect={false}
        returnKeyType="search"
        style={APP_FONT}
        className="flex-1 py-2 text-[15px] text-ink"
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChangeText("")} hitSlop={12}>
          <Ionicons name="close-circle" size={18} color={t.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** A small pill of context ("This month ₹3,24,500"). */
export function BandPill({ children }: { children: ReactNode }) {
  return (
    <View className="self-start rounded-full bg-subtle px-3 py-1.5">
      <Text className="text-[13px] font-semibold tabular-nums text-ink">{children}</Text>
    </View>
  );
}

/** Text at the top of a screen: ink, or muted when `faint`. */
export function BandText({ children, className = "", faint = false, header = false }: { children: ReactNode; className?: string; faint?: boolean; header?: boolean }) {
  return (
    <Text accessibilityRole={header ? "header" : undefined} className={`${faint ? "text-muted" : "text-ink"} ${className}`}>
      {children}
    </Text>
  );
}

/**
 * A single choice at the top of a screen. "segments" sit together on one track (Mine / Everyone),
 * the chosen one raised on a card; "chips" are separate pills (Overdue / Today / Tomorrow), the
 * chosen one in the gym colour.
 */
export function BandChoice<T extends string>({ label, options, value, onChange, variant = "chips" }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; variant?: "segments" | "chips" }) {
  const { fill, onFill } = useBrand();
  const segments = variant === "segments";
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className={segments ? "flex-row rounded-full bg-subtle p-[3px]" : "flex-row flex-wrap gap-2"}>
      {options.map((o) => {
        const on = o.value === value;
        const look = segments ? (on ? "bg-card" : "") : on ? "" : "border border-line bg-card";
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, checked: on }}
            onPress={() => onChange(o.value)}
            className={`items-center justify-center rounded-full px-3.5 ${segments ? "min-h-9 flex-1" : "min-h-11"} ${look}`}
            style={!segments && on ? { backgroundColor: fill } : undefined}
          >
            <Text className={`${segments ? "text-[13px]" : "text-sm"} ${on ? "font-bold" : "font-medium"} ${!segments && on ? "" : on ? "text-ink" : "text-muted"}`} style={!segments && on ? { color: onFill } : undefined}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
