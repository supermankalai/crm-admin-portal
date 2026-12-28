import { useState } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { BandButton } from "@/components/band-header";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { firstName } from "@/lib/home";
import { useUnreadCount } from "@/lib/inbox-queries";
import { useMembership } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";
import { openInMore } from "@/nav/more-links";
import { Avatar } from "./avatar";
import { ProfileSheet } from "./profile-sheet";

/** Home's title: a hello with the member's first name. */
export function useHomeTitle() {
  const { user } = useSession();
  const name = firstName(user?.name);
  return name ? `Hi, ${name}` : "Home";
}

/**
 * The member's picture at the top of Home (photo, or the drawing picked by gender), with a small
 * + or camera badge: tapping it opens the sheet to add or change the photo.
 */
export function MemberAvatar() {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  // Photo and gender come from the membership query: cached for offline, no polling.
  const me = useMembership().data?.member;
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={me?.photoUrl ? "Change profile photo" : "Add a profile photo"} onPress={() => setEditing(true)} disabled={!me} hitSlop={6}>
        <Avatar photoUrl={me?.photoUrl ?? null} gender={me?.gender ?? null} size={44} />
        <View style={{ backgroundColor: fill, borderColor: t.page }} className="absolute -bottom-1 -right-1 h-5 w-5 items-center justify-center rounded-full border-2">
          <Ionicons name={me?.photoUrl ? "camera" : "add"} size={me?.photoUrl ? 10 : 12} color={onFill} />
        </View>
      </Pressable>
      <ProfileSheet open={editing} gender={me?.gender ?? null} onClose={() => setEditing(false)} />
    </>
  );
}

/** Home's round header buttons: notifications and (when the gym has a shop) the cart. */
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
