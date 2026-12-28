import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GymLogo, ROLE_LABEL } from "@/components/gym-header";
import { Button, EmptyState, FormError, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { FALLBACK_BRAND } from "@/lib/colors";
import { errorMessage } from "@/lib/errors";
import { useTheme } from "@/lib/theme";
import { api, selectGym, signOut, updateGyms, type GymSummary } from "@/lib/session";

/** Pick which gym to use — a person can be staff in one gym and a member in another. */
export default function SelectGymScreen() {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const { user, gyms, gymNotice } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(gymNotice);
  const card = useCardStyle();
  const t = useTheme();

  // Refresh the list (roles, plans and logos may have changed); the cached list shows meanwhile.
  useQuery({
    queryKey: ["me"],
    // Name, email and phone: memory only.
    meta: { sensitive: true },
    queryFn: async () => {
      const me = await api.call("me");
      await updateGyms(me.gyms);
      return me;
    },
  });

  const choose = async (g: GymSummary) => {
    setError(null);
    setBusy(g.slug);
    try {
      await selectGym(g.slug);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerStyle={{ paddingTop: insets.top + 28, paddingBottom: insets.bottom + 24 }}>
      <View className="gap-1 px-5 pb-5">
        <View className="mb-2">
          <GymLogo name="GymPilot" logoUrl={null} brandColor={FALLBACK_BRAND} size={56} />
        </View>
        <Text accessibilityRole="header" className="text-[28px] font-extrabold leading-[34px] tracking-[-0.56px] text-ink">
          {user ? `Hi ${user.name.split(" ")[0]}` : "Choose a gym"}
        </Text>
        <Text className="text-base text-muted">Choose the gym you want to use.</Text>
      </View>
      <View className="gap-3 px-4">
        <FormError message={error} />
        {gyms.length === 0 ? (
          <EmptyState icon="business-outline" title="No gyms yet" description="Your account isn't connected to any gym. Ask your gym for an invite." />
        ) : (
          gyms.map((g) => {
            const disabled = !g.appAccess.allowed || !online;
            return (
              <Pressable
                key={g.slug}
                accessibilityRole="button"
                accessibilityLabel={`${g.name}, ${ROLE_LABEL[g.role]}${g.appAccess.allowed ? "" : ". Not available in the app on this gym's plan"}`}
                accessibilityState={{ disabled, busy: busy === g.slug }}
                disabled={disabled || !!busy}
                onPress={() => choose(g)}
                style={card}
                className={`flex-row items-center gap-3 rounded-[22px] bg-card p-4 ${disabled ? "opacity-60" : "active:opacity-80"}`}
              >
                <GymLogo name={g.name} logoUrl={g.logoUrl} brandColor={g.brandColor} size={48} />
                <View className="flex-1 gap-1">
                  <Text className="text-lg font-bold text-ink">{g.name}</Text>
                  <View className="self-start rounded-full bg-subtle px-2.5 py-0.5">
                    <Text className="text-xs font-semibold text-ink">{ROLE_LABEL[g.role]}</Text>
                  </View>
                  {!g.appAccess.allowed ? <Text className="mt-1 text-sm text-warn">This gym&apos;s plan doesn&apos;t include the app yet.</Text> : null}
                </View>
                <Ionicons name={busy === g.slug ? "hourglass-outline" : "chevron-forward"} size={20} color={t.muted} />
              </Pressable>
            );
          })
        )}
        {!online ? <FormError message="You're offline. Connect to the internet to open a gym." /> : null}
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </View>
    </ScrollView>
  );
}
