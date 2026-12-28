import { Alert, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BandTail } from "@/components/band-header";
import { StatusChip } from "@/components/status-chip";
import { Card, EmptyState, FormError, ListRow, Skeleton } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage } from "@/lib/errors";
import { api } from "@/lib/session";

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Signed-in devices; sign any of them out (its tokens stop working immediately). */
export default function DevicesScreen() {
  const online = useOnline();
  const qc = useQueryClient();
  const devices = useQuery({ queryKey: ["me", "devices"], queryFn: () => api.call("devices"), meta: { sensitive: true } });
  const revoke = useMutation({
    mutationFn: (deviceId: string) => api.call("revokeDevice", { params: { deviceId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "devices"] }),
  });
  const problem = devices.error ?? revoke.error;

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <BandTail />
      <View className="gap-4 p-4">
        <FormError message={problem ? errorMessage(problem) : null} />
        <Card className="p-0">
          {devices.isPending ? (
            <View className="gap-2 p-4">
              <Skeleton />
              <Skeleton className="h-5 w-2/3" />
            </View>
          ) : devices.data?.devices.length ? (
            devices.data.devices.map((d) => (
              <ListRow
                key={d.id}
                icon={d.platform === "ios" ? "logo-apple" : d.platform === "android" ? "logo-android" : "globe-outline"}
                topic={d.current ? "money" : "checkins"}
                title={`${d.name}${d.current ? " (this device)" : ""}`}
                right={d.current ? <StatusChip label="This phone" tone="green" /> : undefined}
                subtitle={`Last used ${dateFmt.format(new Date(d.lastSeenAt))}`}
                accessibilityHint="Signs this device out"
                onPress={
                  d.current || !online
                    ? undefined
                    : () =>
                        Alert.alert(`Sign out ${d.name}?`, "That device will need to sign in again.", [
                          { text: "Cancel", style: "cancel" },
                          { text: "Sign out", style: "destructive", onPress: () => revoke.mutate(d.id) },
                        ])
                }
              />
            ))
          ) : (
            <EmptyState icon="phone-portrait-outline" title="No devices" />
          )}
        </Card>
        {!online ? <FormError message="You're offline. Connect to manage your devices." /> : null}
        <Text className="px-1 text-sm text-zinc-500">To sign out this device, use Sign out on the previous screen.</Text>
      </View>
    </ScrollView>
  );
}
