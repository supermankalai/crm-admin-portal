import { View } from "react-native";
import { useRouter } from "expo-router";
import { BandButton } from "@/components/band-header";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { firstName } from "@/lib/home";
import { useUnreadCount } from "@/lib/inbox-queries";
import { openInMore } from "@/nav/more-links";

/** Home's title: a hello with the member's first name. */
export function useHomeTitle() {
  const { user } = useSession();
  const name = firstName(user?.name);
  return name ? `Hi, ${name}` : "Home";
}

/** Home's band buttons: notifications and (when the gym has a shop) the cart. */
export function HomeActions() {
  const { gym } = useSession();
  const router = useRouter();
  const unread = useUnreadCount();
  const cart = useCart();
  if (!gym) return null;
  const hasShop = Boolean(gym.shop || gym.shopOrders);
  return (
    <View className="flex-row gap-2">
      <BandButton icon="notifications-outline" label={unread ? `Notifications, ${unread} unread` : "Notifications"} count={unread} onPress={() => openInMore(router, "/more/notifications")} />
      {hasShop ? <BandButton icon="cart-outline" label={`Cart, ${cart.count} ${cart.count === 1 ? "item" : "items"}`} count={cart.count} onPress={() => openInMore(router, "/more/shop/cart")} /> : null}
    </View>
  );
}
