import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/text";
import { BandText } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { Button, Card, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { exerciseLine } from "@/lib/fitness";
import { JoinLiveButton } from "@/components/live-join";
import { useCompleteWorkout, useMemberSessions, useMemberWorkouts, type MemberWorkouts } from "@/lib/fitness-queries";
import { dateTime, dayLabel, time } from "@/lib/format";
import { TOPICS } from "@/lib/palette";

type Day = MemberWorkouts["plans"][number]["days"][number];

/** The member's plans from their trainer, day by day, with "mark as done" and their PT sessions. */
export default function WorkoutsTab() {
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useMemberWorkouts();
  const sessions = useMemberSessions();
  const upcoming = (sessions.data?.sessions ?? []).filter((s) => s.status === "SCHEDULED");
  const week = q.data?.plans.length ? q.data.thisWeek : null;

  return (
    <Screen
      title="Workouts"
      onRefresh={() => Promise.all([q.refetch(), sessions.refetch()])}
      hero={
        week === null ? undefined : (
          <BandText faint className="text-[15px]">
            {week === 0 ? "No workouts logged in the last 7 days." : `${week} ${week === 1 ? "workout" : "workouts"} in the last 7 days — keep it up.`}
          </BandText>
        )
      }
    >
      {upcoming.length ? (
        <Card className="gap-3">
          <SectionHeading icon="person" topic="followUps" title="Personal training" />
          {upcoming.map((s) => (
            <View key={s.id} style={{ backgroundColor: TOPICS.followUps.tint }} className="gap-1 rounded-2xl p-3">
              <Text className="text-base font-bold text-zinc-900">
                {dayLabel(s.startsAt, tz)} · {time(s.startsAt, tz)}
              </Text>
              <Text className="text-sm text-zinc-700">
                With {s.trainer}
                {s.focus ? ` · ${s.focus}` : ""}
                {s.deliveryMode === "ONLINE" ? " · Online" : ""}
              </Text>
              <JoinLiveButton link={{ kind: "pt", sessionId: s.id }} mode={s.deliveryMode} startsAt={s.startsAt} endsAt={s.endsAt} timeZone={tz} label="Join your session" />
            </View>
          ))}
        </Card>
      ) : null}

      {q.isPending ? (
        [0, 1].map((i) => <Skeleton key={i} className="h-40 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : !q.data?.plans.length ? (
        <EmptyState icon="fitness-outline" title="No workout plan yet" description="When your trainer gives you a plan, it shows up here with every exercise, set and rep." />
      ) : (
        <>
          {q.data.plans.map((p) => (
            <View key={p.id} className="gap-3">
              <View className="flex-row items-start gap-3 px-1">
                <IconSquare icon="barbell" topic="members" size={40} />
                <View className="flex-1">
                  <Text accessibilityRole="header" className="text-xl font-bold text-zinc-900">
                    {p.title}
                  </Text>
                  <Text className="text-sm text-zinc-500">From {p.trainer}</Text>
                  {p.notes ? <Text className="mt-1 text-base text-zinc-700">{p.notes}</Text> : null}
                </View>
              </View>
              {p.days.map((d) => (
                <DayCard key={d.id} day={d} tz={tz} />
              ))}
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

function DayCard({ day, tz }: { day: Day; tz: string }) {
  const online = useOnline();
  const { gym } = useSession();
  const complete = useCompleteWorkout();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const writable = !!gym?.access.writable;

  const save = () =>
    complete.mutate(
      { dayId: day.id, note },
      {
        onSuccess: () => {
          setDone(true);
          setNoting(false);
          setNote("");
        },
      }
    );

  return (
    <Card className="gap-3">
      <View className="flex-row items-start justify-between gap-2">
        <Text className="flex-1 text-[17px] font-bold text-zinc-900">{day.title}</Text>
        {day.timesCompleted ? <StatusChip label={`Done ${day.timesCompleted}×`} tone="green" /> : null}
      </View>
      {day.exercises.map((e, i) => (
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
      {day.lastCompletedAt ? <Text className="text-sm text-zinc-500">Last done {dateTime(day.lastCompletedAt, tz)}</Text> : null}
      {done ? (
        <View accessibilityRole="alert" className="flex-row items-center gap-2 rounded-xl bg-emerald-100 p-3">
          <Text className="flex-1 text-base font-medium text-emerald-900">Nice work — logged.</Text>
        </View>
      ) : null}
      <FormError message={complete.error ? errorMessage(complete.error) : null} />
      {noting ? <TextField label="Note (only you and your trainer see it)" value={note} onChangeText={setNote} placeholder="How did it feel?" maxLength={500} multiline /> : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button label="Mark as done" icon="checkmark-done-outline" onPress={save} loading={complete.isPending} disabled={!online || !writable} />
        </View>
        {!noting ? <Button label="Add note" variant="soft" onPress={() => setNoting(true)} disabled={!online || !writable} /> : null}
      </View>
    </Card>
  );
}
