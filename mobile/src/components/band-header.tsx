import type { ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import { APP_FONT, Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { leaveGym } from "@/lib/session";
import { withAlpha } from "@/lib/palette";
import { GymLogo, ROLE_LABEL } from "./gym-header";

/** Space under the band that the first card covers (see Screen's overlap). */
export const OVERLAP = 30;

/** Two faint rings in the band's corner. Decoration only. */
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
 * The gym-coloured band at the top of a tab screen: gym logo, gym and role (tap to switch gym when
 * there is more than one), the screen title, an optional button on the right and optional controls
 * or numbers under the title (`hero`).
 */
export function BandHeader({ title, right, hero, overlap = false }: { title: string; right?: ReactNode; hero?: ReactNode; overlap?: boolean }) {
  const { gym, gyms } = useSession();
  const { brand, onBrand } = useBrand();
  const router = useRouter();
  if (!gym) return null;
  const canSwitch = gyms.filter((g) => g.appAccess.allowed).length > 1;
  return (
    <View style={{ backgroundColor: brand, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingBottom: overlap ? 22 + OVERLAP + 8 : 22 }} className="overflow-hidden px-4 pt-3">
      <Rings color={onBrand} />
      <View className="flex-row items-center gap-3">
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
          <View style={{ width: 44, height: 44, borderRadius: 22 }} className="items-center justify-center overflow-hidden bg-white">
            <GymLogo name={gym.name} logoUrl={gym.logoUrl} brandColor={gym.brandColor} size={30} />
          </View>
          <View className="flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Text numberOfLines={1} style={{ color: withAlpha(onBrand, 0.94) }} className="shrink text-[13px]">
                {gym.name} · {ROLE_LABEL[gym.role]}
              </Text>
              {canSwitch ? <Ionicons name="swap-horizontal" size={14} color={onBrand} /> : null}
            </View>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: onBrand }} className="text-[23px] font-bold leading-7">
              {title}
            </Text>
          </View>
        </Pressable>
        {right}
      </View>
      {hero ? <View className="mt-4">{hero}</View> : null}
    </View>
  );
}

/** A round see-through button for the band (add, close, filters). */
export function BandButton({ icon, label, onPress, accessibilityHint, count = 0 }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; accessibilityHint?: string; count?: number }) {
  const { brandText, onBrand } = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      hitSlop={6}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: withAlpha(onBrand, 0.16) }}
      className="items-center justify-center active:opacity-70"
    >
      <Ionicons name={icon} size={22} color={onBrand} />
      {count > 0 ? (
        <View style={{ position: "absolute", top: 2, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: onBrand }} className="items-center justify-center px-1">
          <Text style={{ color: brandText, fontSize: 11, fontWeight: "700" }}>{count > 99 ? "99+" : count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * The rounded end of the band under a stack screen's (gym-coloured) native header. Put it first in
 * the screen's content; `children` sit on the band (a summary, a search field). With `overlap`, the
 * first card after it can pull up over the band by OVERLAP.
 */
export function BandTail({ children, overlap = false }: { children?: ReactNode; overlap?: boolean }) {
  const { brand, onBrand } = useBrand();
  return (
    <View style={{ backgroundColor: brand, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingBottom: overlap ? 18 + OVERLAP : children ? 20 : 16 }} className="overflow-hidden px-4 pt-1">
      <Rings color={onBrand} />
      {children}
    </View>
  );
}

/** A white button on the band ("Add product"). */
export function BandAction({ label, icon, onPress, disabled }: { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; disabled?: boolean }) {
  const { brandText } = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-1.5 rounded-[14px] bg-white px-4 ${disabled ? "opacity-60" : "active:opacity-80"}`}
    >
      {icon ? <Ionicons name={icon} size={18} color={brandText} /> : null}
      <Text style={{ color: brandText }} className="text-[15px] font-bold">
        {label}
      </Text>
    </Pressable>
  );
}

/** A white search field on the band. */
export function BandSearch({ label, value, onChangeText, placeholder }: { label: string; value: string; onChangeText: (v: string) => void; placeholder?: string }) {
  return (
    <View className="h-12 flex-row items-center gap-2.5 rounded-[14px] bg-white px-3.5">
      <Ionicons name="search" size={18} color="#52525b" />
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#a1a1aa"
        autoCorrect={false}
        returnKeyType="search"
        style={APP_FONT}
        className="flex-1 py-2 text-[15px] text-zinc-900"
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChangeText("")} hitSlop={12}>
          <Ionicons name="close-circle" size={18} color="#a1a1aa" />
        </Pressable>
      ) : null}
    </View>
  );
}

/** A see-through pill on the band ("This month ₹3,24,500"). */
export function BandPill({ children }: { children: ReactNode }) {
  const { onBrand } = useBrand();
  return (
    <View style={{ backgroundColor: withAlpha(onBrand, 0.18) }} className="self-start rounded-full px-3 py-1.5">
      <Text style={{ color: onBrand }} className="text-[13px] font-medium">
        {children}
      </Text>
    </View>
  );
}

/** Text on the band, in the colour that reads on the gym colour. */
export function BandText({ children, className = "", faint = false, header = false }: { children: ReactNode; className?: string; faint?: boolean; header?: boolean }) {
  const { onBrand } = useBrand();
  return (
    <Text accessibilityRole={header ? "header" : undefined} style={{ color: faint ? withAlpha(onBrand, 0.85) : onBrand }} className={className}>
      {children}
    </Text>
  );
}

/**
 * A single choice on the band. "segments" sit together in one see-through pill (Mine / Everyone);
 * "chips" are separate pills (Overdue / Today / Tomorrow). The chosen one is white.
 */
export function BandChoice<T extends string>({ label, options, value, onChange, variant = "chips" }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; variant?: "segments" | "chips" }) {
  const { brandText, onBrand } = useBrand();
  const segments = variant === "segments";
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className={segments ? "flex-row rounded-full p-[3px]" : "flex-row flex-wrap gap-2"} style={segments ? { backgroundColor: withAlpha(onBrand, 0.18) } : undefined}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, checked: on }}
            onPress={() => onChange(o.value)}
            className={`items-center justify-center rounded-full px-3.5 ${segments ? "min-h-9" : "min-h-11"}`}
            style={{ backgroundColor: on ? "#ffffff" : segments ? "transparent" : withAlpha(onBrand, 0.18) }}
          >
            <Text style={{ color: on ? brandText : onBrand }} className={`${segments ? "text-[13px]" : "text-sm"} ${on ? "font-bold" : "font-medium"}`}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
