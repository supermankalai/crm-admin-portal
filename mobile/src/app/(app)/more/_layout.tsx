import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

/** The More tab always has its menu underneath, even when a screen in it is opened from another tab. */
export const unstable_settings = { anchor: "index" };

export default function MoreLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="appearance" options={{ title: "Appearance" }} />
      <Stack.Screen name="security" options={{ title: "App lock" }} />
      <Stack.Screen name="devices" options={{ title: "Your devices" }} />
      <Stack.Screen name="password" options={{ title: "Change password" }} />
      <Stack.Screen name="attendance" options={{ title: "Attendance" }} />
      <Stack.Screen name="payments" options={{ title: "Payments & invoices" }} />
      <Stack.Screen name="invoice/[invoiceId]" options={{ title: "Invoice" }} />
      <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
      <Stack.Screen name="notification-settings" options={{ title: "Alerts on this phone" }} />
      <Stack.Screen name="announcements" options={{ title: "Announcements" }} />
      <Stack.Screen name="shop/index" options={{ title: "Gym shop" }} />
      <Stack.Screen name="shop/cart" options={{ title: "Your cart" }} />
      <Stack.Screen name="shop/orders/index" options={{ title: "My orders" }} />
      <Stack.Screen name="shop/orders/[orderId]" options={{ title: "Order" }} />
      <Stack.Screen name="shop-orders" options={{ title: "Shop orders" }} />
      <Stack.Screen name="shop-products/index" options={{ title: "Products" }} />
      <Stack.Screen name="shop-products/edit" options={{ title: "Product" }} />
      <Stack.Screen name="expenses/index" options={{ title: "Expenses" }} />
      <Stack.Screen name="expenses/add" options={{ title: "Add expense" }} />
      <Stack.Screen name="studio/index" options={{ title: "GymPilot Studio" }} />
      <Stack.Screen name="studio/[group]" options={{ title: "Studio" }} />
      <Stack.Screen name="profile" options={{ title: "My details" }} />
      <Stack.Screen name="friends" options={{ title: "Bring a friend" }} />
      <Stack.Screen name="guest-pass" options={{ title: "Send a guest pass" }} />
      <Stack.Screen name="freeze" options={{ title: "Freeze my plan" }} />
      <Stack.Screen name="delete-account" options={{ title: "Delete my account", presentation: "modal" }} />
    </Stack>
  );
}
