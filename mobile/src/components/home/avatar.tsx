import { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";
import type { Gender } from "@fitcrm/shared/domain/gender";
import { absoluteUrl } from "@/lib/config";
import { useTheme } from "@/lib/theme";

/**
 * The member's round picture: their profile photo, or, without one, a drawn avatar picked by
 * gender (male, female, or a neutral one when gender isn't set or is "Other"). The drawings are
 * bundled, so they show offline. The photo link is short-lived and can come back stale from the
 * phone's cache: if it fails to load, the drawing shows until a fresh link arrives. The drawing's
 * figure keeps its own colours (it is a picture); its circle is the theme's `subtle`.
 */
export function Avatar({ photoUrl, gender, size = 64 }: { photoUrl: string | null; gender: Gender | null; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const t = useTheme();
  if (photoUrl && photoUrl !== failedUrl) {
    return (
      <Image
        testID="avatar-photo"
        source={{ uri: absoluteUrl(photoUrl) ?? undefined }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        contentFit="cover"
        cachePolicy="memory"
        onError={() => setFailedUrl(photoUrl)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  const kind = gender === "MALE" ? "male" : gender === "FEMALE" ? "female" : "neutral";
  return (
    <View testID={`avatar-${kind}`} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Defs>
          <ClipPath id="round">
            <Circle cx="32" cy="32" r="32" />
          </ClipPath>
        </Defs>
        <G clipPath="url(#round)">
          <Rect width="64" height="64" fill={t.subtle} />
          {kind === "female" ? <Path d="M14 40c0-17 7-27 18-27s18 10 18 27v8H14z" fill="#3f2a20" /> : null}
          {/* Shoulders */}
          <Path d="M8 64c0-13 10.7-20 24-20s24 7 24 20z" fill={kind === "female" ? "#e1567c" : kind === "male" ? "#2f6fdf" : "#8a8a96"} />
          {/* Neck and face */}
          <Rect x="27.5" y="36" width="9" height="10" rx="4" fill={kind === "neutral" ? "#b9b9c3" : "#f2c29b"} />
          <Circle cx="32" cy="28" r="11" fill={kind === "neutral" ? "#c9c9d2" : "#f6cfac"} />
          {kind === "male" ? <Path d="M21 27c0-8 5-12.5 11-12.5S43 19 43 27c-2.5-4-6-5.5-11-5.5S23.5 23 21 27z" fill="#2b211c" /> : null}
          {kind === "female" ? <Path d="M21 28c0-8.5 5-13.5 11-13.5S43 19.5 43 28c-3-5-6.5-7-11-7s-8 2-11 7z" fill="#3f2a20" /> : null}
        </G>
      </Svg>
    </View>
  );
}
