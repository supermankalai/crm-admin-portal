import { Alert, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { InitialsAvatar } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { Card, ListRow, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { useTheme } from "@/lib/theme";
import { useUnreadCount } from "@/lib/inbox-queries";
import { can } from "@/lib/staff";
import { tabsFor } from "@/nav/tabs";
import { api, leaveGym, signOut, updateGyms } from "@/lib/session";

export default function MoreScreen() {
  const router = useRouter();
  const { gyms, gym } = useSession();
  const me = useQuery({
    queryKey: ["me"],
    // Name, email and phone: memory only.
    meta: { sensitive: true },
    queryFn: async () => {
      const r = await api.call("me");
      await updateGyms(r.gyms);
      return r;
    },
  });
  const canSwitch = gyms.filter((g) => g.appAccess.allowed).length > 1;
  const unread = useUnreadCount();
  const theme = useTheme().name;

  return (
    <Screen title="More" onRefresh={() => me.refetch()}>
      <Card>
        {me.data ? (
          <View className="flex-row items-center gap-3">
            <InitialsAvatar name={me.data.user.name} size={52} />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text accessibilityRole="header" className="text-lg font-bold text-ink">
                {me.data.user.name}
              </Text>
              {me.data.user.email ? <Text numberOfLines={1} className="text-sm text-muted">{me.data.user.email}</Text> : null}
              {me.data.user.phone ? <Text className="text-sm text-muted">{me.data.user.phone}</Text> : null}
            </View>
          </View>
        ) : (
          <View className="gap-2">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
          </View>
        )}
      </Card>

      <Card className="p-0">
        <ListRow
          icon="notifications-outline"
          title="Notifications"
          subtitle={unread ? (unread === 1 ? "1 unread" : `${unread} unread`) : "Reminders, waitlist news and alerts"}
          onPress={() => router.push("/more/notifications")}
        />
        <ListRow icon="megaphone-outline" title="Announcements" subtitle={`News from ${gym?.name ?? "your gym"}`} onPress={() => router.push("/more/announcements")} />
        <ListRow icon="options-outline" title="Alerts on this phone" subtitle="Choose what you're notified about" onPress={() => router.push("/more/notification-settings")} />
      </Card>

      {gym?.role === "MEMBER" ? (
        <Card className="p-0">
          <ListRow icon="person-circle-outline" title="My details" subtitle="Contact details and emergency contact" onPress={() => router.push("/more/profile")} />
          <ListRow icon="card-outline" title="My membership" subtitle="Plan, dates, freeze and credits" onPress={() => router.push("/card/membership")} />
          <ListRow icon="snow-outline" title="Freeze my plan" subtitle="Ask the gym to pause your plan" onPress={() => router.push("/more/freeze")} />
          <ListRow icon="people-outline" title="Bring a friend" subtitle="Guest passes and your referral link" onPress={() => router.push("/more/friends")} />
          <ListRow icon="footsteps-outline" title="Attendance" subtitle="Your check-in history" onPress={() => router.push("/more/attendance")} />
          {!tabsFor(gym.role, gym).includes("progress") ? (
            <ListRow icon="trending-up-outline" title="Progress" subtitle="Weight, measurements and photos" onPress={() => router.push("/progress")} />
          ) : null}
          <ListRow icon="wallet-outline" title="Payments & invoices" onPress={() => router.push("/more/payments")} />
          {gym.shop ? <ListRow icon="bag-handle-outline" title="Gym shop" subtitle="Order here, collect and pay at the desk" onPress={() => router.push("/more/shop")} /> : null}
          {gym.shop || gym.shopOrders ? <ListRow icon="receipt-outline" title="My orders" onPress={() => router.push("/more/shop/orders")} /> : null}
        </Card>
      ) : null}

      {gym && gym.role !== "MEMBER" && can(gym.permissions, "expenses.add") ? (
        <Card className="p-0">
          <ListRow icon="wallet-outline" title="Expenses" subtitle={can(gym.permissions, "expenses.manage") ? "Rent, salary, bills and approvals" : "Add what you paid for the gym"} onPress={() => router.push("/more/expenses")} />
        </Card>
      ) : null}

      {gym && gym.role !== "MEMBER" && gym.shop && (can(gym.permissions, "shop.orders") || can(gym.permissions, "shop.manage")) ? (
        <Card className="p-0">
          {can(gym.permissions, "shop.orders") ? <ListRow icon="bag-handle-outline" title="Shop orders" subtitle="Pack, hand over and take payment" onPress={() => router.push("/more/shop-orders")} /> : null}
          {can(gym.permissions, "shop.manage") ? <ListRow icon="pricetags-outline" title="Products" subtitle="What members can order" onPress={() => router.push("/more/shop-products")} /> : null}
        </Card>
      ) : null}

      <Card className="p-0">
        {canSwitch ? (
          <ListRow
            icon="swap-horizontal"
            title="Switch gym"
            subtitle={gym?.name}
            onPress={async () => {
              await leaveGym();
              router.replace("/select-gym");
            }}
          />
        ) : null}
        <ListRow icon="contrast-outline" title="Appearance" subtitle={theme === "dark" ? "Dark" : "Light"} onPress={() => router.push("/more/appearance")} />
        <ListRow icon="finger-print" title="App lock" subtitle="Face ID or fingerprint" onPress={() => router.push("/more/security")} />
        <ListRow icon="phone-portrait-outline" title="Your devices" subtitle="See and sign out devices" onPress={() => router.push("/more/devices")} />
        <ListRow icon="key-outline" title="Change password" onPress={() => router.push("/more/password")} />
      </Card>

      <Card className="p-0">
        <ListRow
          icon="log-out-outline"
          title="Sign out"
          destructive
          onPress={() =>
            Alert.alert("Sign out?", "Your saved data on this device will be removed.", [
              { text: "Cancel", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
      </Card>
    </Screen>
  );
}
