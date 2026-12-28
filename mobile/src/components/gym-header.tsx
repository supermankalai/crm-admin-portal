import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";

export const ROLE_LABEL = { OWNER: "Owner", MANAGER: "Manager", FRONT_DESK: "Front desk", TRAINER: "Trainer", MEMBER: "Member" } as const;

/** The gym's logo, or its initial on the gym colour. */
export function GymLogo({ name, logoUrl, brandColor, size = 40 }: { name: string; logoUrl: string | null; brandColor?: string; size?: number }) {
  const { brand, onBrand } = useBrand(brandColor);
  const [failed, setFailed] = useState(false);
  const uri = absoluteUrl(logoUrl);
  if (uri && !failed) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: 10 }} contentFit="contain" accessibilityIgnoresInvertColors onError={() => setFailed(true)} cachePolicy="memory" />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: brand }} className="items-center justify-center">
      <Text style={{ color: onBrand, fontSize: size * 0.45, fontWeight: "700" }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}
