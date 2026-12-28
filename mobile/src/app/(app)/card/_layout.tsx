import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function CardLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="membership" options={{ title: "My membership" }} />
    </Stack>
  );
}
