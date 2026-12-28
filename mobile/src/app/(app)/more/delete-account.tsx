import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { Button, Card, FormError, TextField, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useRequestDeletion } from "@/lib/inbox-queries";
import { useTheme } from "@/lib/theme";

/** Ask the gym to delete the account. Says plainly what happens, and needs an explicit tick. */
export default function DeleteAccount() {
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const request = useRequestDeletion();
  const t = useTheme();
  const card = useCardStyle();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  const gymName = gym?.name ?? "your gym";

  if (done) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4">
        <View accessibilityRole="alert" className="rounded-2xl bg-good-soft p-4">
          <Text className="text-base font-medium text-ink">Request sent. {gymName} will delete your account and let you know if anything needs sorting out first.</Text>
        </View>
        <Button label="Back to profile" onPress={() => router.back()} />
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-4 p-4">
        <Card className="gap-3">
          <View className="flex-row items-center gap-3">
            <IconSquare icon="trash" tone="red" size={40} />
            <Text className="flex-1 text-base font-bold text-ink">When {gymName} completes your request:</Text>
          </View>
          <View className="gap-2">
            {[
              "Your app account for this gym is closed and you're signed out.",
              "Your contact details, emergency contact, measurements, progress photos, workouts and notifications are deleted.",
              "Invoices, payments and visit records are kept for the gym's accounts, without your name.",
              "Your membership itself isn't cancelled by this — please speak to the front desk about that.",
            ].map((line) => (
              <View key={line} className="flex-row gap-2">
                <Text className="text-base text-muted">•</Text>
                <Text className="flex-1 text-base text-muted">{line}</Text>
              </View>
            ))}
          </View>
        </Card>
        <TextField label="Anything you'd like to tell the gym? (optional)" value={reason} onChangeText={setReason} multiline maxLength={500} />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmed }}
          onPress={() => setConfirmed((c) => !c)}
          style={card}
          className="min-h-12 flex-row items-center gap-3 rounded-2xl bg-card px-3"
        >
          <Ionicons name={confirmed ? "checkbox" : "square-outline"} size={26} color={confirmed ? t.bad : t.muted} />
          <Text className="flex-1 text-base text-ink">I understand this can&apos;t be undone.</Text>
        </Pressable>
        <FormError message={request.error ? errorMessage(request.error) : null} />
        {!online ? <FormError message="You're offline. Sending the request needs a connection." /> : null}
        <Button label="Ask the gym to delete my account" variant="danger" onPress={() => request.mutate(reason.trim(), { onSuccess: () => setDone(true) })} loading={request.isPending} disabled={!online || !confirmed} />
      </View>
    </ScrollView>
  );
}
