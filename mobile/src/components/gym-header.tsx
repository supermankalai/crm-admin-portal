import { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";

export const ROLE_LABEL = { OWNER: "Owner", MANAGER: "Manager", FRONT_DESK: "Front desk", TRAINER: "Trainer", MEMBER: "Member" } as const;

/**
 * The gym's logo, or its initial on the gym colour. `round` makes the monogram a circle and puts
 * a logo on a card circle with a hairline (the tab-screen header).
 */
export function GymLogo({ name, logoUrl, brandColor, size = 40, round = false }: { name: string; logoUrl: string | null; brandColor?: string; size?: number; round?: boolean }) {
  const { fill, onFill } = useBrand(brandColor);
  const [failed, setFailed] = useState(false);
  const uri = absoluteUrl(logoUrl);
  const radius = round ? size / 2 : 10;
  if (uri && !failed) {
    // Logos are drawn for light backgrounds (the web shows them on white), so they always sit on
    // white: a dark logo would vanish on Dark.
    const inner = round ? size * 0.68 : size * 0.8;
    return (
      <View testID="gym-logo" style={{ width: size, height: size, borderRadius: radius, backgroundColor: "white" }} className="items-center justify-center overflow-hidden border border-line">
        <Image source={{ uri }} style={{ width: inner, height: inner }} contentFit="contain" accessibilityIgnoresInvertColors onError={() => setFailed(true)} cachePolicy="memory" />
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: fill }} className="items-center justify-center">
      <Text style={{ color: onFill, fontSize: size * 0.42, fontWeight: "800" }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}
