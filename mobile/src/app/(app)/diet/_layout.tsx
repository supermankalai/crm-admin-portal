import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function DietLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="meal" options={{ title: "Meal" }} />
      <Stack.Screen name="shopping" options={{ title: "Shopping list" }} />
    </Stack>
  );
}
