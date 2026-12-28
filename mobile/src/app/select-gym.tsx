import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { OVERLAP, Rings } from "@/components/band-header";
import { GymLogo, ROLE_LABEL } from "@/components/gym-header";
import { Button, EmptyState, FormError, LIFT } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { withAlpha } from "@/lib/palette";
import { api, selectGym, signOut, updateGyms, type GymSummary } from "@/lib/session";

/** A gym's own colour for its card, or grey when it isn't a plain hex colour. */
const gymColour = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#52525B");

/** Pick which gym to use — a person can be staff in one gym and a member in another. */
export default function SelectGymScreen() {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const { user, gyms, gymNotice } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(gymNotice);
  const { brand, onBrand } = useBrand();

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
    <ScrollView className="flex-1 bg-zinc-100" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
      <View style={{ backgroundColor: brand, paddingTop: insets.top + 28, paddingBottom: 24 + OVERLAP, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }} className="gap-1 overflow-hidden px-5">
        <Rings color={onBrand} />
        <Text accessibilityRole="header" style={{ color: onBrand }} className="text-[26px] font-bold">
          {user ? `Hi ${user.name.split(" ")[0]}` : "Choose a gym"}
        </Text>
        <Text style={{ color: withAlpha(onBrand, 0.85) }} className="text-base">
          Choose the gym you want to use.
        </Text>
      </View>
      <View className="gap-3 px-4" style={{ marginTop: -OVERLAP }}>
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
                style={LIFT}
                className={`flex-row items-center gap-3 overflow-hidden rounded-[20px] bg-white p-4 ${disabled ? "opacity-60" : "active:opacity-80"}`}
              >
                <View style={{ backgroundColor: gymColour(g.brandColor) }} className="absolute bottom-0 left-0 top-0 w-1.5" />
                <GymLogo name={g.name} logoUrl={g.logoUrl} brandColor={g.brandColor} size={48} />
                <View className="flex-1 gap-1">
                  <Text className="text-lg font-bold text-zinc-900">{g.name}</Text>
                  <View style={{ backgroundColor: withAlpha(gymColour(g.brandColor), 0.14) }} className="self-start rounded-full px-2.5 py-0.5">
                    <Text className="text-xs font-semibold text-zinc-800">{ROLE_LABEL[g.role]}</Text>
                  </View>
                  {!g.appAccess.allowed ? <Text className="mt-1 text-sm text-amber-700">This gym&apos;s plan doesn&apos;t include the app yet.</Text> : null}
                </View>
                <Ionicons name={busy === g.slug ? "hourglass-outline" : "chevron-forward"} size={20} color="#a1a1aa" />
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
