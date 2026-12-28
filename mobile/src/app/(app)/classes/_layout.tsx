import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function ClassesLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[sessionId]" options={{ title: "Class" }} />
    </Stack>
  );
}
