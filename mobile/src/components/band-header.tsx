import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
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
function Rings({ color }: { color: string }) {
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
    <View style={{ backgroundColor: brand, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingBottom: overlap ? 22 + OVERLAP + 8 : 22 }} className="overflow-hidden px-4 pt-2">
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
          className="min-h-11 flex-1 flex-row items-center gap-2.5"
        >
          <View style={{ width: 40, height: 40, borderRadius: 20 }} className="items-center justify-center overflow-hidden bg-white">
            <GymLogo name={gym.name} logoUrl={gym.logoUrl} brandColor={gym.brandColor} size={28} />
          </View>
          <Text numberOfLines={1} style={{ color: withAlpha(onBrand, 0.94) }} className="shrink text-[13px] font-medium">
            {gym.name} · {ROLE_LABEL[gym.role]}
          </Text>
          {canSwitch ? <Ionicons name="swap-horizontal" size={18} color={onBrand} /> : null}
        </Pressable>
        {right}
      </View>
      <Text accessibilityRole="header" numberOfLines={1} style={{ color: onBrand }} className="mt-3 text-2xl font-bold">
        {title}
      </Text>
      {hero ? <View className="mt-4">{hero}</View> : null}
    </View>
  );
}

/** A round see-through button for the band (add, close, filters). */
export function BandButton({ icon, label, onPress, accessibilityHint }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; accessibilityHint?: string }) {
  const { onBrand } = useBrand();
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

/** Text on the band, in the colour that reads on the gym colour. */
export function BandText({ children, className = "", faint = false }: { children: ReactNode; className?: string; faint?: boolean }) {
  const { onBrand } = useBrand();
  return (
    <Text style={{ color: faint ? withAlpha(onBrand, 0.85) : onBrand }} className={className}>
      {children}
    </Text>
  );
}
