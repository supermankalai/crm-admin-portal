import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

/** Before a gym is chosen the colour is GymPilot's own (useBrand's fallback). */
export default function AuthLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="otp" options={{ title: "Sign in with a code" }} />
      <Stack.Screen name="invite" options={{ title: "Join your gym" }} />
    </Stack>
  );
}
