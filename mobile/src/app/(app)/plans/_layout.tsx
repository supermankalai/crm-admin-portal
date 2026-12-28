import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function PlansLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[planId]" options={{ title: "Plan" }} />
      <Stack.Screen name="edit" options={{ title: "Workout plan", presentation: "modal" }} />
      <Stack.Screen name="assign" options={{ title: "Give to a client", presentation: "modal" }} />
    </Stack>
  );
}
