import { View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { InitialsAvatar, IconSquare } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { MEMBERSHIP_STATE, StatusChip } from "@/components/status-chip";
import { Button, Card, EmptyState, Skeleton } from "@/components/ui";
import { date } from "@/lib/format";
import { useMemberCard } from "@/lib/member-queries";

/** The member's home: who they are and their current membership at a glance. */
export default function CardScreen() {
  const router = useRouter();
  const card = useMemberCard();
  const membership = card.data?.membership ?? null;
  const state = membership ? MEMBERSHIP_STATE[membership.state] : null;

  return (
    <Screen title="Membership" onRefresh={() => card.refetch()} overlap>
      <Card lifted className="items-center gap-2 py-6">
        {card.isPending ? (
          <Skeleton className="h-14 w-48" />
        ) : card.data ? (
          <>
            <InitialsAvatar name={card.data.member.name} size={64} />
            <Text accessibilityRole="header" className="text-2xl font-bold text-zinc-900">
              {card.data.member.name}
            </Text>
            <Text className="font-mono text-base text-zinc-500">{card.data.member.memberNumber}</Text>
          </>
        ) : null}
      </Card>

      {card.data && !membership ? <EmptyState icon="card-outline" title="No active membership" description="Ask the front desk about joining or renewing." /> : null}

      {membership && state ? (
        <Card className="gap-3">
          <View className="flex-row items-center gap-3">
            <IconSquare icon="card" topic="members" />
            <Text className="flex-1 text-lg font-bold text-zinc-900">{membership.planName}</Text>
            <StatusChip label={state.label} tone={state.tone} />
          </View>
          <Text className="text-base text-zinc-700">{membership.state === "frozen" && membership.frozen ? `Frozen until ${date(membership.frozen.to)}` : `Valid until ${date(membership.endDate)}`}</Text>
          {membership.classCreditsRemaining !== null ? (
            <Text className="text-base text-zinc-700">
              {membership.classCreditsRemaining} class{membership.classCreditsRemaining === 1 ? "" : "es"} left
            </Text>
          ) : null}
          <Button label="Membership details" variant="soft" onPress={() => router.push("/card/membership")} />
        </Card>
      ) : null}
    </Screen>
  );
}
