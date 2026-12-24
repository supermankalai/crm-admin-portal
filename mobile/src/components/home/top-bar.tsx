import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { GymLogo } from "@/components/gym-header";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { firstName } from "@/lib/home";
import { useUnreadCount } from "@/lib/inbox-queries";
import { openInMore } from "@/nav/more-links";

function IconButton({ icon, label, count, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; count: number; onPress: () => void }) {
  const { brand, onBrand } = useBrand();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="h-11 w-11 items-center justify-center rounded-full active:bg-zinc-100 dark:active:bg-zinc-800">
      <Ionicons name={icon} size={24} color="#52525b" />
      {count > 0 ? (
        <View style={{ backgroundColor: brand }} className="absolute right-0.5 top-0.5 min-w-5 items-center rounded-full px-1">
          <Text style={{ color: onBrand }} className="text-xs font-bold">
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Home's top bar: greeting, notifications and (when the gym has a shop) the cart. */
export function HomeTopBar() {
  const { gym, user } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();
  const cart = useCart();
  if (!gym) return null;
  const hasShop = Boolean(gym.shop || gym.shopOrders);
  const name = firstName(user?.name);
  return (
    <View style={{ paddingTop: insets.top + 8 }} className="flex-row items-center gap-3 border-b border-zinc-200 bg-white px-4 pb-3 dark:border-zinc-800 dark:bg-zinc-950">
      <GymLogo name={gym.name} logoUrl={gym.logoUrl} brandColor={gym.brandColor} size={36} />
      <View className="flex-1">
        <Text numberOfLines={1} className="text-xs text-zinc-500 dark:text-zinc-400">
          {gym.name}
        </Text>
        <Text accessibilityRole="header" numberOfLines={1} className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
          {name ? `Hi, ${name}` : "Home"}
        </Text>
      </View>
      <IconButton icon="notifications-outline" label={unread ? `Notifications, ${unread} unread` : "Notifications"} count={unread} onPress={() => openInMore(router, "/more/notifications")} />
      {hasShop ? (
        <IconButton icon="cart-outline" label={`Cart, ${cart.count} ${cart.count === 1 ? "item" : "items"}`} count={cart.count} onPress={() => openInMore(router, "/more/shop/cart")} />
      ) : null}
    </View>
  );
}
