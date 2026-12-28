import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BandTail, BandText, OVERLAP } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Button, Card, EmptyState } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { exerciseLine } from "@/lib/fitness";
import { useTrainerPlan } from "@/lib/fitness-queries";
import { TOPICS } from "@/lib/palette";

/** A plan, read-only, with Edit (author or manager) and "Give to a client". */
export default function PlanDetailScreen() {
  const { planId } = useLocalSearchParams<{ planId: string }>();
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const writable = online && !!gym?.access.writable;
  const q = useTrainerPlan(planId);
  const p = q.data;
  if (!p) return <EmptyState icon="clipboard-outline" title={q.isPending ? "Loading…" : "Plan not found"} description={q.error ? errorMessage(q.error) : undefined} />;

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <BandTail overlap>
        <View className="gap-1">
          <BandText header className="text-2xl font-bold">
            {p.title}
          </BandText>
          <BandText faint className="text-sm">
            {p.member ? `For ${p.member.name}` : "Template"} · by {p.trainer}
          </BandText>
        </View>
      </BandTail>
      <View className="gap-4 px-4" style={{ marginTop: -OVERLAP }}>
        <Card lifted className="gap-2">
          <View className="flex-row items-center gap-3">
            <IconSquare icon={p.member ? "person" : "copy"} topic={p.member ? "members" : "followUps"} />
            <Text className="flex-1 text-base font-semibold text-zinc-800">
              {p.days.length} {p.days.length === 1 ? "day" : "days"}
            </Text>
            <StatusChip label={p.status === "ACTIVE" ? "Active" : p.status === "DRAFT" ? "Draft" : "Archived"} tone={p.status === "ACTIVE" ? "green" : "zinc"} />
          </View>
          {p.notes ? <Text className="text-base text-zinc-700">{p.notes}</Text> : null}
        </Card>
        <View className="flex-row gap-2">
          {p.canEdit ? (
            <View className="flex-1">
              <Button label="Edit" icon="create-outline" onPress={() => router.push({ pathname: "/plans/edit", params: { planId: p.id } })} disabled={!writable} />
            </View>
          ) : null}
          <View className="flex-1">
            <Button label="Give to a client" variant="soft" icon="person-add-outline" onPress={() => router.push({ pathname: "/plans/assign", params: { planId: p.id, title: p.title } })} disabled={!writable} />
          </View>
        </View>
        {p.days.map((d) => (
          <Card key={d.id} className="gap-2">
            <Text className="text-[17px] font-bold text-zinc-900">{d.title}</Text>
            {d.exercises.map((e, i) => (
              <View key={e.id} accessible className="flex-row gap-3">
                <View style={{ backgroundColor: TOPICS.members.tint }} className="h-7 w-7 items-center justify-center rounded-full">
                  <Text style={{ color: TOPICS.members.solid }} className="text-[13px] font-bold">
                    {i + 1}
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-base font-medium text-zinc-900">{e.name}</Text>
                  {exerciseLine(e) ? <Text className="text-sm text-zinc-500">{exerciseLine(e)}</Text> : null}
                  {e.notes ? <Text className="text-sm italic text-zinc-500">{e.notes}</Text> : null}
                </View>
              </View>
            ))}
          </Card>
        ))}
      </View>
    </ScrollView>
  );
}
