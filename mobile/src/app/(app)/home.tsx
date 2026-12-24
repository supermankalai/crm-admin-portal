import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { AnnouncementsPreview } from "@/components/home/announcements-preview";
import { BannerCarousel } from "@/components/home/banner-carousel";
import { MemberCard } from "@/components/home/member-card";
import { ProgressPreview } from "@/components/home/progress-preview";
import { RenewSheet } from "@/components/home/renew-sheet";
import { StudioRow } from "@/components/home/studio-row";
import { HomeTopBar } from "@/components/home/top-bar";
import { Screen } from "@/components/screen";
import { OptionSheet, type ShopProduct } from "@/components/shop/shop-ui";
import { Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { useHomeBanners, useHomeSummary, type HomeBanner } from "@/lib/member-queries";
import { gymKey } from "@/lib/query";

/**
 * Member Home: your plan at a glance, the gym's offers, news and your progress. Each section
 * loads (and fails) on its own, so one slow or broken request never blanks the screen.
 */
export default function HomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { gym } = useSession();
  const { brand } = useBrand();
  const cart = useCart();
  const banners = useHomeBanners();
  const summary = useHomeSummary();
  const [choosing, setChoosing] = useState<ShopProduct | null>(null);
  const [renewing, setRenewing] = useState(false);
  const shopPath = gym?.shop ? "/shop" : "/more/shop";

  const open = (b: HomeBanner) => {
    if (b.action === "PRODUCT" || b.action === "SHOP") router.push(shopPath);
    else if (b.action === "CLASSES") router.push("/classes");
    else if (b.action === "ANNOUNCEMENT" && b.announcementId) router.push({ pathname: "/more/announcements", params: { id: b.announcementId } });
  };

  const act = (b: HomeBanner) => {
    if (b.action === "PRODUCT" && b.product) {
      const p = b.product;
      if (!p.inStock) return router.push(shopPath);
      if (p.options.length) setChoosing({ ...p, description: null });
      else cart.add(p.id, null);
      return;
    }
    open(b);
  };

  return (
    <Screen title="Home" header={<HomeTopBar />} onRefresh={() => qc.invalidateQueries({ queryKey: gymKey(gym?.slug ?? "none") })}>
      <MemberCard onRenew={() => setRenewing(true)} />

      {banners.isPending ? (
        <Skeleton className="h-36 w-full rounded-2xl" />
      ) : banners.data ? (
        <BannerCarousel banners={banners.data.banners} onOpen={open} onAction={act} />
      ) : (
        <Pressable accessibilityRole="button" onPress={() => banners.refetch()} className="min-h-11 justify-center">
          <Text className="text-base text-zinc-500 dark:text-zinc-400">Offers couldn&apos;t load. Tap to try again.</Text>
        </Pressable>
      )}

      {gym?.shop ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Gym shop. Order here, collect and pay at the desk" onPress={() => router.push(shopPath)}>
          <Card className="flex-row items-center gap-3">
            <View style={{ backgroundColor: `${brand}22` }} className="h-11 w-11 items-center justify-center rounded-full">
              <Ionicons name="bag-handle-outline" size={22} color={brand} />
            </View>
            <View className="flex-1">
              <Text className="text-base font-semibold text-zinc-900 dark:text-zinc-50">Gym shop</Text>
              <Text className="text-sm text-zinc-600 dark:text-zinc-400">Order here, collect and pay at the desk</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#a1a1aa" />
          </Card>
        </Pressable>
      ) : null}

      {gym?.studio ? <StudioRow onOpen={() => router.push("/more/studio")} /> : null}

      <AnnouncementsPreview />
      <ProgressPreview />

      <OptionSheet
        product={choosing}
        onClose={() => setChoosing(null)}
        onPick={(option) => {
          if (choosing) cart.add(choosing.id, option);
          setChoosing(null);
        }}
      />
      <RenewSheet open={renewing} hasPlan={summary.data?.state !== "none"} onClose={() => setRenewing(false)} />
    </Screen>
  );
}
