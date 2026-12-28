import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, FlatList, Pressable, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useBrand } from "@/hooks/use-brand";
import type { HomeBanner } from "@/lib/member-queries";
import { withAlpha } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { BannerCard } from "./banner-card";

const ADVANCE_MS = 6_000;
const RESUME_AFTER_TOUCH_MS = 10_000;

/**
 * Swipeable promo banners with page dots. Moves on by itself every 6 s, but only when the phone's
 * "reduce motion" setting is off, and stops for a while after the member touches it.
 */
export function BannerCarousel({ banners, onOpen, onAction }: { banners: HomeBanner[]; onOpen: (b: HomeBanner) => void; onAction: (b: HomeBanner) => void }) {
  const { mark } = useBrand();
  const t = useTheme();
  const list = useRef<FlatList<HomeBanner>>(null);
  // Until laid out, assume the screen width minus the page padding.
  const window = useWindowDimensions();
  const [width, setWidth] = useState(Math.max(window.width - 32, 1));
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [pausedUntil, setPausedUntil] = useState(0);

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setReduceMotion(on));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const go = (i: number) => {
    setIndex(i);
    list.current?.scrollToOffset({ offset: i * width, animated: !reduceMotion });
  };

  useEffect(() => {
    if (reduceMotion || banners.length < 2) return;
    const id = setInterval(() => {
      if (Date.now() < pausedUntil) return;
      setIndex((i) => {
        const next = (i + 1) % banners.length;
        list.current?.scrollToOffset({ offset: next * width, animated: true });
        return next;
      });
    }, ADVANCE_MS);
    return () => clearInterval(id);
  }, [reduceMotion, banners.length, width, pausedUntil]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  if (banners.length === 0) return null;
  return (
    <View onLayout={(e) => setWidth(Math.max(e.nativeEvent.layout.width, 1))} className="gap-2">
      <FlatList
        ref={list}
        data={banners}
        keyExtractor={(b) => b.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onTouchStart={() => setPausedUntil(Date.now() + RESUME_AFTER_TOUCH_MS)}
        onMomentumScrollEnd={onScrollEnd}
        renderItem={({ item }) => <BannerCard banner={item} width={width} onOpen={() => onOpen(item)} onAction={() => onAction(item)} />}
      />
      {banners.length > 1 ? (
        <View className="flex-row justify-center">
          {banners.map((b, i) => (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={`Show offer ${i + 1} of ${banners.length}`}
              accessibilityState={{ selected: i === index }}
              onPress={() => go(i)}
              className="h-11 w-8 items-center justify-center"
            >
              <View style={{ backgroundColor: i === index ? mark : withAlpha(t.muted, 0.4) }} className={`h-2 rounded-full ${i === index ? "w-5" : "w-2"}`} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
