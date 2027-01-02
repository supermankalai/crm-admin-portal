import { Stack } from "expo-router";
import { useStackHeader } from "@/hooks/use-stack-header";

export default function MembersLayout() {
  const header = useStackHeader();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[memberId]" options={{ title: "Member" }} />
      <Stack.Screen name="new" options={{ title: "Add member", presentation: "modal" }} />
      <Stack.Screen name="enquiry" options={{ title: "Add enquiry", presentation: "modal" }} />
      <Stack.Screen name="pay" options={{ title: "Record payment", presentation: "modal" }} />
      <Stack.Screen name="sell" options={{ title: "Sell membership", presentation: "modal" }} />
      <Stack.Screen name="dues" options={{ title: "Pending payments" }} />
      <Stack.Screen name="check-ins" options={{ title: "Check-ins" }} />
      <Stack.Screen name="upgrade" options={{ title: "Upgrade membership", presentation: "modal" }} />
      <Stack.Screen name="extend" options={{ title: "Extend membership", presentation: "modal" }} />
      <Stack.Screen name="transfer" options={{ title: "Transfer membership", presentation: "modal" }} />
    </Stack>
  );
}
