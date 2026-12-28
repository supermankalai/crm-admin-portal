import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function ProgressLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="log" options={{ title: "Log measurements", presentation: "modal" }} />
      <Stack.Screen name="photo" options={{ title: "Progress photo" }} />
    </Stack>
  );
}
