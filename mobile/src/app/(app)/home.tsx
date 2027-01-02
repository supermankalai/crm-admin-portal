import { useState } from "react";
import { Pressable } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { AnnouncementsPreview } from "@/components/home/announcements-preview";
import { BannerCarousel } from "@/components/home/banner-carousel";
import { DietPreview } from "@/components/home/diet-preview";
import { FriendRow } from "@/components/home/friend-row";
import { MemberCard } from "@/components/home/member-card";
import { ProgressPreview } from "@/components/home/progress-preview";
import { RenewSheet } from "@/components/home/renew-sheet";
import { ShopStrip } from "@/components/home/shop-strip";
import { StudioRow } from "@/components/home/studio-row";
import { HomeActions, MemberAvatar, useHomeTitle } from "@/components/home/top-bar";
import { Entrance } from "@/components/motion";
import { Screen } from "@/components/screen";
import { OptionSheet, type ShopProduct } from "@/components/shop/shop-ui";
import { Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { useHomeBanners, useHomeSummary, type HomeBanner } from "@/lib/member-queries";
import { gymKey } from "@/lib/query";
import { openInMore } from "@/nav/more-links";

/**
 * Member Home: your plan at a glance, the gym's offers, news and your progress. Each section
 * loads (and fails) on its own, so one slow or broken request never blanks the screen.
 */
export default function HomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { gym } = useSession();
  const cart = useCart();
  const banners = useHomeBanners();
  const summary = useHomeSummary();
  const [choosing, setChoosing] = useState<ShopProduct | null>(null);
  const [renewing, setRenewing] = useState(false);
  const title = useHomeTitle();
  const shopPath = gym?.shop ? "/shop" : "/more/shop";
  const openShop = () => (shopPath === "/shop" ? router.push(shopPath) : openInMore(router, shopPath));

  const open = (b: HomeBanner) => {
    if (b.action === "PRODUCT" || b.action === "SHOP") openShop();
    else if (b.action === "CLASSES") router.push("/classes");
    else if (b.action === "ANNOUNCEMENT" && b.announcementId) openInMore(router, { pathname: "/more/announcements", params: { id: b.announcementId } });
  };

  const act = (b: HomeBanner) => {
    if (b.action === "PRODUCT" && b.product) {
      const p = b.product;
      if (!p.inStock) return openShop();
      if (p.options.length) setChoosing({ ...p, description: null });
      else cart.add(p.id, null);
      return;
    }
    open(b);
  };

  return (
    <Screen title={title} neu avatar={<MemberAvatar />} right={<HomeActions />} onRefresh={() => qc.invalidateQueries({ queryKey: gymKey(gym?.slug ?? "none") })}>
      <Entrance index={0} playKey="home">
        <MemberCard onRenew={() => setRenewing(true)} />
      </Entrance>

      <Entrance index={1} playKey="home">
        {banners.isPending ? (
          <Skeleton className="h-36 w-full rounded-[22px]" />
        ) : banners.data ? (
          <BannerCarousel banners={banners.data.banners} onOpen={open} onAction={act} />
        ) : (
          <Pressable accessibilityRole="button" onPress={() => banners.refetch()} className="min-h-11 justify-center">
            <Text className="text-base text-muted">Offers couldn&apos;t load. Tap to try again.</Text>
          </Pressable>
        )}
      </Entrance>

      {gym?.shop ? (
        <Entrance index={2} playKey="home">
          <ShopStrip onChoose={setChoosing} onOpenShop={openShop} />
        </Entrance>
      ) : null}

      {gym?.studio ? (
        <Entrance index={3} playKey="home">
          <StudioRow onOpen={() => openInMore(router, "/more/studio")} />
        </Entrance>
      ) : null}

      <Entrance index={2} playKey="home">
        <DietPreview />
      </Entrance>

      <Entrance index={4} playKey="home">
        <FriendRow onOpen={() => openInMore(router, "/more/friends")} />
      </Entrance>

      <Entrance index={4} playKey="home">
        <AnnouncementsPreview />
      </Entrance>
      <Entrance index={5} playKey="home">
        <ProgressPreview />
      </Entrance>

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
