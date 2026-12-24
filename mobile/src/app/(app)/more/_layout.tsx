import { Stack } from "expo-router";

export default function MoreLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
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
      <Stack.Screen name="studio/index" options={{ title: "GymPilot Studio", headerStyle: { backgroundColor: "#09090b" }, headerTintColor: "#fafafa" }} />
      <Stack.Screen name="studio/[group]" options={{ title: "Studio", headerStyle: { backgroundColor: "#09090b" }, headerTintColor: "#fafafa" }} />
      <Stack.Screen name="profile" options={{ title: "My details" }} />
      <Stack.Screen name="delete-account" options={{ title: "Delete my account", presentation: "modal" }} />
    </Stack>
  );
}
