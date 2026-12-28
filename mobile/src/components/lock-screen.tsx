import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useBrand } from "@/hooks/use-brand";
import { authenticate, biometricSupport } from "@/lib/biometrics";
import { withAlpha } from "@/lib/palette";
import { signOut, unlocked } from "@/lib/session";
import { Button } from "./ui";

/** Full-screen biometric lock. Rendered instead of the app: nothing is mounted behind it. */
export function LockScreen() {
  const [label, setLabel] = useState("Biometrics");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { brand, brandText } = useBrand();

  const tryUnlock = useCallback(async () => {
    setBusy(true);
    const ok = await authenticate("Unlock GymPilot");
    setBusy(false);
    if (ok) await unlocked();
    else setFailed(true);
  }, []);

  // Prompt straight away when the lock appears.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const support = await biometricSupport();
      if (cancelled) return;
      setLabel(support.label);
      const ok = await authenticate("Unlock GymPilot");
      if (cancelled) return;
      if (ok) await unlocked();
      else setFailed(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View accessibilityViewIsModal className="flex-1 items-center justify-center gap-6 bg-zinc-100 px-8">
      <View style={{ backgroundColor: withAlpha(brand, 0.14) }} className="h-24 w-24 items-center justify-center rounded-[32px]">
        <Ionicons name="lock-closed" size={44} color={brandText} />
      </View>
      <Text accessibilityRole="header" className="text-center text-2xl font-bold text-zinc-900">
        GymPilot is locked
      </Text>
      <Text className="text-center text-base text-zinc-600">{failed ? `${label} didn't work. Try again, or sign out and sign in with your password.` : `Use ${label} to continue.`}</Text>
      <View className="w-full gap-3">
        <Button label={`Unlock with ${label}`} icon="finger-print" onPress={tryUnlock} loading={busy} />
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </View>
    </View>
  );
}
