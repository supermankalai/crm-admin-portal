import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail } from "@/components/band-header";
import { SectionHeading } from "@/components/blocks";
import { BrandSwitch, Card, FormError, ListRow } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { authenticate, biometricSupport, type BiometricSupport } from "@/lib/biometrics";
import { DEFAULT_PREFS, secure, type Prefs } from "@/lib/secure";
import { applyAppSwitcherProtection } from "@/hooks/use-app-lock";

const TIMEOUTS = [
  { minutes: 0, label: "Immediately" },
  { minutes: 1, label: "After 1 minute" },
  { minutes: 5, label: "After 5 minutes" },
  { minutes: 15, label: "After 15 minutes" },
];

/** Optional biometric unlock after the first sign-in, and when to lock after leaving the app. */
export default function SecurityScreen() {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = support?.label ?? "biometrics";
  const { brandText } = useBrand();

  useEffect(() => {
    void secure.getPrefs().then(setPrefs);
    void biometricSupport().then(setSupport);
  }, []);

  const save = async (next: Prefs) => {
    setPrefs(next);
    await secure.setPrefs(next);
    await applyAppSwitcherProtection(next);
  };

  const toggle = async (on: boolean) => {
    setError(null);
    if (on) {
      // Confirm it works before relying on it.
      const ok = await authenticate(`Turn on ${label} unlock`);
      if (!ok) {
        setError("Couldn't confirm it's you. Biometric unlock is still off.");
        return;
      }
    }
    await save({ ...prefs, biometrics: on });
  };

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <BandTail />
      <View className="gap-4 p-4">
        {support && !support.available ? <FormError message="Set up Face ID or a fingerprint in your phone settings to use this." /> : null}
        <Card className="p-0">
          <ListRow
            icon="finger-print"
            topic="members"
            title={`Unlock with ${label}`}
            subtitle="Ask for it when you open the app"
            right={<BrandSwitch accessibilityLabel={`Unlock with ${label}`} value={prefs.biometrics} disabled={!support?.available} onValueChange={(v) => void toggle(v)} />}
          />
        </Card>
        <FormError message={error} />
        {prefs.biometrics ? (
          <>
            <SectionHeading icon="lock-closed" topic="neutral" title="Lock the app when I leave it" />
            <Card className="p-0">
              {TIMEOUTS.map((t) => (
                <ListRow
                  key={t.minutes}
                  title={t.label}
                  onPress={() => void save({ ...prefs, lockAfterMinutes: t.minutes })}
                  right={prefs.lockAfterMinutes === t.minutes ? <Ionicons accessibilityLabel="Selected" name="checkmark-circle" size={22} color={brandText} /> : <View />}
                />
              ))}
            </Card>
          </>
        ) : null}
        <Text className="px-1 text-sm text-zinc-500">Your face or fingerprint never leaves this phone. GymPilot only learns whether the check passed.</Text>
      </View>
    </ScrollView>
  );
}
