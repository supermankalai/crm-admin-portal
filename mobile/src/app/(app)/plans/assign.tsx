import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BandTail, BandText } from "@/components/band-header";
import { EmptyState, FormError, ListRow, Skeleton, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage } from "@/lib/errors";
import { useAssignPlan, useTrainerClients } from "@/lib/fitness-queries";

/** Copy a plan to one of my clients as their active plan. */
export default function AssignPlan() {
  const { planId, title } = useLocalSearchParams<{ planId: string; title: string }>();
  const router = useRouter();
  const online = useOnline();
  const clients = useTrainerClients();
  const assign = useAssignPlan();
  const card = useCardStyle();
  const [chosen, setChosen] = useState<string | null>(null);

  const give = (memberId: string) => {
    setChosen(memberId);
    assign.mutate({ planId, memberId }, { onSuccess: (r) => router.replace({ pathname: "/plans/[planId]", params: { planId: r.planId } }) });
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10">
      <BandTail>
        <BandText faint className="text-[15px]">
          “{title}” is copied to the client as their active plan. Later edits to this one won&apos;t change theirs.
        </BandText>
      </BandTail>
      <View className="gap-4 p-4">
        <FormError message={assign.error ? errorMessage(assign.error) : null} />
        {!online ? <FormError message="You're offline. This needs a connection." /> : null}
        {clients.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : !clients.data?.clients.length ? (
          <EmptyState icon="people-outline" title="No clients yet" description="A manager assigns clients to you in the web portal." />
        ) : (
          <View style={card} className="overflow-hidden rounded-[22px] bg-card">
            {clients.data.clients.map((c) => (
              <ListRow
                key={c.memberId}
                icon="person-outline"
                title={c.name}
                subtitle={assign.isPending && chosen === c.memberId ? "Giving plan…" : (c.activePlan ? `Current plan: ${c.activePlan}` : "No active plan")}
                onPress={online && !assign.isPending ? () => give(c.memberId) : undefined}
                accessibilityHint="Gives this plan to the client"
              />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
