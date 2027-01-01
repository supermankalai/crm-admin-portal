import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function ClientsLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[memberId]" options={{ title: "Client" }} />
      <Stack.Screen name="diet-check" options={{ title: "Diet check" }} />
      <Stack.Screen name="session" options={{ title: "Book a PT session", presentation: "modal" }} />
    </Stack>
  );
}
