import { useCallback, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useFocusEffect } from "expo-router";
import { PREFERENCE_LABELS, type PreferenceKey } from "@fitcrm/shared/domain/notifications";
import { BandTail } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { Banner, BrandSwitch, Button, Card, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage } from "@/lib/errors";
import { usePreferences, useUpdatePreferences } from "@/lib/inbox-queries";
import { pushAvailable, pushPermission, registerForPush } from "@/lib/push";

/**
 * Which alerts this phone shows for this gym. The switches change what the gym's server sends;
 * the in-app list always keeps everything. Turning alerts on here is the only place we ask the
 * system for notification permission.
 */
export default function NotificationSettings() {
  const online = useOnline();
  const prefs = usePreferences();
  const update = useUpdatePreferences();
  const [permission, setPermission] = useState<"granted" | "not-asked" | "denied" | null>(null);
  const [registering, setRegistering] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const available = pushAvailable();
  const card = useCardStyle();

  useFocusEffect(
    useCallback(() => {
      void pushPermission().then(setPermission);
    }, [])
  );

  const turnOn = async () => {
    setRegistering(true);
    setResult(null);
    const status = await registerForPush({ ask: true });
    setRegistering(false);
    setPermission(await pushPermission());
    setResult(status === "registered" ? "Alerts are on for this phone." : status === "denied" ? null : "This phone can't receive alerts right now. The in-app list still works.");
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10">
      <BandTail />
      <View className="gap-4 p-4">
        {!available ? (
          <Banner tone="info" icon="information-circle-outline" inline>
            Phone alerts need the installed GymPilot app (not Expo Go on Android). Everything still appears under Notifications.
          </Banner>
        ) : permission === "denied" ? (
          <Card className="gap-3">
            <View className="flex-row items-center gap-3">
              <IconSquare icon="notifications-off" />
              <Text className="flex-1 text-base text-ink">Notifications are turned off for GymPilot in your phone&apos;s settings.</Text>
            </View>
            <Button label="Open phone settings" variant="soft" icon="settings-outline" onPress={() => Linking.openSettings()} />
          </Card>
        ) : permission === "not-asked" ? (
          <Card className="gap-3">
            <View className="flex-row items-center gap-3">
              <IconSquare icon="notifications" />
              <Text className="flex-1 text-base text-ink">Get class reminders, waitlist news and announcements on this phone. Alerts never show personal details.</Text>
            </View>
            <Button label="Turn on alerts" icon="notifications-outline" onPress={turnOn} loading={registering} disabled={!online} />
          </Card>
        ) : null}
        {result ? (
          <View accessibilityRole="alert" className="rounded-2xl bg-good-soft p-4">
            <Text className="text-base font-medium text-ink">{result}</Text>
          </View>
        ) : null}

        <SectionHeading title="Alert me about" />
        {prefs.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : !prefs.data ? (
          <FormError message={errorMessage(prefs.error)} />
        ) : (
          <View style={card} className="overflow-hidden rounded-[22px] bg-card">
            {prefs.data.available.map((key: PreferenceKey, i: number) => (
              <View key={key} className={`min-h-16 flex-row items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-line" : ""}`}>
                <View className="flex-1">
                  <Text className="text-base text-ink">{PREFERENCE_LABELS[key].label}</Text>
                  <Text className="text-sm text-muted">{PREFERENCE_LABELS[key].description}</Text>
                </View>
                <BrandSwitch
                  accessibilityLabel={PREFERENCE_LABELS[key].label}
                  accessibilityHint={PREFERENCE_LABELS[key].description}
                  value={prefs.data.preferences[key]}
                  onValueChange={(v) => update.mutate({ [key]: v })}
                  disabled={!online || update.isPending}
                />
              </View>
            ))}
          </View>
        )}
        <FormError message={update.error ? errorMessage(update.error) : null} />
        <Text className="px-1 text-sm text-muted">These settings are for this gym only. Turned-off alerts still appear in your notifications list.</Text>
      </View>
    </ScrollView>
  );
}
