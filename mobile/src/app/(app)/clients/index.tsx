import { useDeferredValue, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PickBanner } from "@/components/pick-banner";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandPill, BandSearch } from "@/components/band-header";
import { InitialsAvatar } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, FormError, ListRow, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useTrainerClients } from "@/lib/fitness-queries";
import { dayLabel, time } from "@/lib/format";
import { MEMBER_STATUS } from "@/lib/staff";
import { useTheme } from "@/lib/theme";

/** The trainer's assigned clients, with their plan and next session at a glance. */
export default function ClientsTab() {
  const router = useRouter();
  // Quick actions' "Log PT session" opens the list to pick the client first.
  const picking = useLocalSearchParams<{ pick?: string }>().pick === "session";
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useTrainerClients();
  const t = useTheme();
  const card = useCardStyle();
  const [text, setText] = useState("");
  const search = useDeferredValue(text.trim().toLowerCase());
  const clients = (q.data?.clients ?? []).filter((c) => !search || c.name.toLowerCase().includes(search) || c.memberNumber.includes(search));

  return (
    <Screen
      title="Clients"
      onRefresh={() => q.refetch()}
      right={q.data ? <BandPill>{`${q.data.clients.length} ${q.data.clients.length === 1 ? "client" : "clients"}`}</BandPill> : undefined}
      hero={(q.data?.clients.length ?? 0) > 6 ? <BandSearch label="Search clients" placeholder="Name or member number" value={text} onChangeText={setText} /> : undefined}
    >
      {picking ? <PickBanner text="Pick the client for the PT session" /> : (
        <View style={card} className="overflow-hidden rounded-[22px] bg-card">
          <ListRow title="Diet check" subtitle="How your clients follow their diet plans this week" icon="nutrition-outline" onPress={() => router.push("/clients/diet-check")} />
        </View>
      )}
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : clients.length === 0 ? (
        <EmptyState icon="people-outline" title={search ? "No match" : "No clients yet"} description={search ? undefined : "A manager assigns clients to you in the web portal."} />
      ) : (
        clients.map((c) => {
          const s = MEMBER_STATUS[c.status];
          return (
            <Pressable
              key={c.memberId}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, ${s.label}${c.activePlan ? `, plan ${c.activePlan}` : ", no active plan"}${c.nextSession ? `, next session ${dayLabel(c.nextSession, tz)} ${time(c.nextSession, tz)}` : ""}`}
              onPress={() => {
                if (!picking) return router.push({ pathname: "/clients/[memberId]", params: { memberId: c.memberId } });
                router.setParams({ pick: undefined });
                router.push({ pathname: "/clients/session", params: { memberId: c.memberId, name: c.name } });
              }}
              style={card}
              className="flex-row items-center gap-3 rounded-[22px] bg-card p-3.5 active:opacity-80"
            >
              <InitialsAvatar name={c.name} />
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-bold text-ink">{c.name}</Text>
                <Text className="text-sm text-muted">{c.activePlan ?? "No active plan"}</Text>
                {c.nextSession ? (
                  <View className="mt-0.5 flex-row items-center gap-1 self-start rounded-full bg-subtle px-2 py-0.5">
                    <Ionicons name="time-outline" size={12} color={t.muted} />
                    <Text className="text-xs font-semibold tabular-nums text-ink">
                      Next PT: {dayLabel(c.nextSession, tz)} {time(c.nextSession, tz)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <StatusChip label={s.label} tone={s.tone} />
            </Pressable>
          );
        })
      )}
    </Screen>
  );
}
