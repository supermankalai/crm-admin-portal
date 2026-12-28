import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import { bannerColors } from "@fitcrm/shared/domain/banners";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";
import { useTheme } from "@/lib/theme";
import type { HomeBanner } from "@/lib/member-queries";

/**
 * One promo banner. The whole card is a button (labelled with its title or image description) that
 * opens where the banner points; its own button does the banner's action ("Add to cart", "Read more").
 * The two are siblings, not nested, so screen readers reach both.
 */
export function BannerCard({ banner, width, onOpen, onAction }: { banner: HomeBanner; width: number; onOpen: () => void; onAction: () => void }) {
  // Designed banners keep the colours the gym picked for them (built from its own colour).
  const { base } = useBrand();
  const t = useTheme();
  const name = banner.title ?? banner.altText ?? "Offer";
  const actionLabel = banner.action === "PRODUCT" && banner.product ? `Add ${banner.product.name} to cart` : banner.buttonText;
  const opens = banner.action !== "NONE";
  const c = banner.kind === "DESIGNED" ? bannerColors(banner.theme ?? "BRAND", base) : null;

  return (
    <View style={{ width, aspectRatio: 2.4, backgroundColor: c?.background ?? t.subtle }} className="overflow-hidden rounded-[22px]">
      <Pressable
        accessibilityRole={opens ? "button" : "image"}
        accessibilityLabel={name}
        disabled={!opens}
        onPress={onOpen}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      >
        {banner.kind === "IMAGE" && banner.imageUrl ? (
          <Image
            source={{ uri: absoluteUrl(banner.imageUrl)!, cacheKey: banner.imageKey ?? undefined }}
            recyclingKey={banner.imageKey}
            cachePolicy="memory-disk"
            contentFit="cover"
            style={{ width: "100%", height: "100%" }}
            accessibilityIgnoresInvertColors
          />
        ) : null}
      </Pressable>
      <View pointerEvents="box-none" className="flex-1 justify-center gap-1 px-5">
        {c ? (
          <View pointerEvents="none" className="gap-1">
            {banner.label ? (
              <Text style={{ color: c.mutedText }} className="text-xs font-semibold uppercase tracking-wide">
                {banner.label}
              </Text>
            ) : null}
            <Text numberOfLines={2} style={{ color: c.text }} className="text-xl font-bold leading-tight">
              {banner.title}
            </Text>
            {banner.subtitle ? (
              <Text numberOfLines={1} style={{ color: c.mutedText }} className="text-sm">
                {banner.subtitle}
              </Text>
            ) : null}
          </View>
        ) : (
          <View className="flex-1" pointerEvents="none" />
        )}
        {actionLabel ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            style={{ backgroundColor: c?.buttonBackground ?? t.card }}
            className={`mt-1 min-h-11 self-start justify-center rounded-full px-4 ${c ? "" : "mb-3"}`}
          >
            <Text style={{ color: c?.buttonText ?? t.ink }} className="text-sm font-semibold">
              {banner.buttonText}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
