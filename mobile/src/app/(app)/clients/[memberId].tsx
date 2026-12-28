import { useState } from "react";
import { Linking, Modal, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { usePreventScreenCapture } from "expo-screen-capture";
import { progressSummary, seriesFor } from "@fitcrm/shared/domain/progress";
import { BandTail, BandText, OVERLAP } from "@/components/band-header";
import { Section, Stat, StatStrip } from "@/components/blocks";
import { ProgressChart } from "@/components/progress-chart";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, FormError, ListRow, Skeleton, TextField } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { absoluteUrl } from "@/lib/config";
import { errorMessage } from "@/lib/errors";
import { changeText, formatValue, PT_STATUS } from "@/lib/fitness";
import { useAddNote, useTrainerClient } from "@/lib/fitness-queries";
import { date, dateTime, dayLabel, time } from "@/lib/format";
import { initials } from "@/lib/palette";
import { MEMBER_STATUS } from "@/lib/staff";

/**
 * A client for their trainer: membership and visits, progress and photos, plans, workouts done,
 * PT sessions and private notes. Sensitive: memory only, screenshots blocked.
 */
export default function ClientDetail() {
  usePreventScreenCapture();
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const writable = !!gym?.access.writable;
  const q = useTrainerClient(memberId);
  const addNote = useAddNote(memberId);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<{ url: string; takenOn: string } | null>(null);
  const { brandText } = useBrand();

  if (q.isPending) {
    return (
      <View className="flex-1 bg-zinc-100">
        <BandTail>
          <View className="h-20" />
        </BandTail>
        <View className="gap-3 p-4">
          <Skeleton className="h-20 w-full rounded-[20px]" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </View>
      </View>
    );
  }
  if (!q.data) return <EmptyState icon="person-outline" title="Couldn't load this client" description={errorMessage(q.error)} />;
  const c = q.data;
  const s = MEMBER_STATUS[c.status];
  const summary = progressSummary(c.progress);
  const weight = seriesFor(c.progress, "weightKg");
  const upcoming = c.sessions.filter((x) => x.status === "SCHEDULED");
  const past = c.sessions.filter((x) => x.status !== "SCHEDULED").reverse();
  const activePlans = c.plans.filter((p) => p.status === "ACTIVE").length;

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail overlap>
        <View className="flex-row items-center gap-3.5">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-[68px] w-[68px] items-center justify-center rounded-full bg-white">
            <Text style={{ color: brandText }} className="text-2xl font-bold">
              {initials(c.member.name)}
            </Text>
          </View>
          <View className="min-w-0 flex-1 gap-1">
            <BandText header className="text-2xl font-bold">
              {c.member.name}
            </BandText>
            <BandText faint className="text-sm">
              #{c.member.memberNumber}
              {c.membership ? ` · ${c.membership.planName} until ${date(c.membership.endDate)}` : ""}
            </BandText>
            {c.visits.lastVisit ? (
              <BandText faint className="text-sm">
                Last visit {dayLabel(c.visits.lastVisit, tz)}
              </BandText>
            ) : null}
            <View className="mt-1 flex-row">
              <StatusChip label={s.label} tone={s.tone} />
            </View>
          </View>
        </View>
      </BandTail>

      <View className="gap-4 px-4" style={{ marginTop: -OVERLAP }}>
        <StatStrip>
          <Stat value={String(c.visits.last30Days)} label="visits, 30 days" />
          <Stat value={String(activePlans)} label={activePlans === 1 ? "active plan" : "active plans"} divider />
          <Stat value={String(upcoming.length)} label={upcoming.length === 1 ? "PT booked" : "PTs booked"} />
        </StatStrip>
        {!c.isMyClient ? (
          <View className="rounded-2xl bg-zinc-200/70 p-3">
            <Text className="text-sm text-zinc-700">You&apos;re viewing as a manager. Progress photos are visible to the client&apos;s own trainers only.</Text>
          </View>
        ) : null}

        {c.isMyClient ? (
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button label="Book PT" icon="calendar-outline" onPress={() => router.push({ pathname: "/clients/session", params: { memberId, name: c.member.name } })} disabled={!online || !writable} />
            </View>
            <View className="flex-1">
              <Button label="New plan" variant="soft" icon="clipboard-outline" onPress={() => router.push({ pathname: "/plans/edit", params: { memberId, memberName: c.member.name } })} disabled={!online || !writable} />
            </View>
          </View>
        ) : null}
        {c.member.phone ? <Button label={`Call ${c.member.phone}`} variant="ghost" icon="call-outline" onPress={() => Linking.openURL(`tel:${c.member.phone}`)} /> : null}

        <Section icon="trending-up" topic="visits" title="Progress">
          {summary.length === 0 ? (
            <Text className="p-4 text-base text-zinc-500">No measurements logged yet.</Text>
          ) : (
            <View className="gap-3 p-4">
              {summary.map((m) => (
                <Text key={m.key} className="text-base text-zinc-800">
                  {m.label}: <Text className="font-semibold">{formatValue(m.key, m.latest)}</Text>
                  {m.change !== null ? <Text className="text-zinc-500">{`  (${changeText(m.key, m.change)} since ${date(m.since)})`}</Text> : null}
                </Text>
              ))}
              {weight.length > 1 ? <ProgressChart points={weight} unit="kg" label="Weight" /> : null}
            </View>
          )}
        </Section>

        {c.photos?.length ? (
          <Section icon="images" topic="shop" title="Photos">
            <View className="flex-row flex-wrap gap-2 p-3">
              {c.photos.map((p) => (
                <Pressable key={p.id} accessibilityRole="imagebutton" accessibilityLabel={`Progress photo from ${date(p.takenOn)}`} onPress={() => setPhoto(p)} className="w-[31%] overflow-hidden rounded-xl bg-zinc-100">
                  <Image source={{ uri: absoluteUrl(p.url)! }} style={{ width: "100%", aspectRatio: 3 / 4 }} contentFit="cover" cachePolicy="memory" accessibilityIgnoresInvertColors />
                  <Text className="px-1.5 py-1 text-xs text-zinc-600">{date(p.takenOn)}</Text>
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}

        <Section icon="clipboard" topic="members" title="Workout plans">
          {c.plans.length === 0 ? (
            <Text className="p-4 text-base text-zinc-500">No plans yet.</Text>
          ) : (
            c.plans.map((p) => (
              <ListRow
                key={p.id}
                title={p.title}
                subtitle={`${p.dayCount} ${p.dayCount === 1 ? "day" : "days"} · updated ${dayLabel(p.updatedAt, tz)}`}
                right={<StatusChip label={p.status === "ACTIVE" ? "Active" : p.status === "DRAFT" ? "Draft" : "Archived"} tone={p.status === "ACTIVE" ? "green" : "zinc"} />}
                onPress={() => router.push({ pathname: "/plans/[planId]", params: { planId: p.id } })}
              />
            ))
          )}
        </Section>

        <Section icon="checkmark-done" topic="money" title="Workouts done">
          {c.completions.length === 0 ? (
            <Text className="p-4 text-base text-zinc-500">None logged yet.</Text>
          ) : (
            c.completions.map((x) => <ListRow key={x.id} icon="checkmark-done-outline" topic="money" title={`${x.plan} · ${x.day}`} subtitle={`${dateTime(x.completedAt, tz)}${x.note ? ` — “${x.note}”` : ""}`} />)
          )}
        </Section>

        <Section icon="person" topic="followUps" title="PT sessions">
          {c.sessions.length === 0 ? (
            <Text className="p-4 text-base text-zinc-500">No sessions in the last 30 days.</Text>
          ) : (
            [...upcoming, ...past].map((x) => (
              <ListRow
                key={x.id}
                title={`${dayLabel(x.startsAt, tz)} ${time(x.startsAt, tz)}`}
                subtitle={[x.focus, `with ${x.trainer}`].filter(Boolean).join(" · ")}
                right={<StatusChip label={PT_STATUS[x.status].label} tone={PT_STATUS[x.status].tone} />}
              />
            ))
          )}
        </Section>

        <Section icon="lock-closed" topic="expiring" title="Private notes">
          <View className="gap-3 p-4">
            <Text className="text-sm text-zinc-500">Only you and the gym&apos;s managers can read these — never the client.</Text>
            {c.notes.map((n) => (
              <View key={n.id} className="gap-0.5 rounded-xl bg-amber-50 p-3">
                <Text className="text-base text-zinc-900">{n.body}</Text>
                <Text className="text-xs text-zinc-500">
                  {n.mine ? "You" : n.author} · {dateTime(n.createdAt, tz)}
                </Text>
              </View>
            ))}
            {c.isMyClient || gym?.role === "OWNER" || gym?.role === "MANAGER" ? (
              <>
                <TextField label="Add a note" value={note} onChangeText={setNote} multiline maxLength={2000} placeholder="Injuries, goals, how sessions are going…" />
                <FormError message={addNote.error ? errorMessage(addNote.error) : null} />
                <Button label="Save note" variant="soft" onPress={() => addNote.mutate(note.trim(), { onSuccess: () => setNote("") })} loading={addNote.isPending} disabled={!online || !writable || !note.trim()} />
              </>
            ) : null}
          </View>
        </Section>

        <Modal visible={!!photo} animationType="fade" onRequestClose={() => setPhoto(null)}>
          {photo ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => setPhoto(null)} className="flex-1 bg-black p-4">
              <Image source={{ uri: absoluteUrl(photo.url)! }} style={{ flex: 1 }} contentFit="contain" cachePolicy="memory" accessibilityIgnoresInvertColors />
              <Text className="py-3 text-center text-base text-white">{date(photo.takenOn)} · tap to close</Text>
            </Pressable>
          ) : null}
        </Modal>
      </View>
    </ScrollView>
  );
}
