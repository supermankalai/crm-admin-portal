import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BandTail, BandText } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { Button, ChipGroup, FormError, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { localToIso } from "@/lib/fitness";
import { useCreateSession } from "@/lib/fitness-queries";
import { localDay } from "@/lib/format";

const WHERE = [
  { value: "IN_PERSON", label: "In person" },
  { value: "ONLINE", label: "Online (video call)" },
] as const;

const DURATIONS = [
  { value: "30", label: "30 min" },
  { value: "45", label: "45 min" },
  { value: "60", label: "1 hour" },
  { value: "90", label: "1½ hours" },
] as const;

/** Book a personal training session. The server refuses clashes with your classes or sessions. */
export default function BookSession() {
  const { memberId, name } = useLocalSearchParams<{ memberId: string; name: string }>();
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const create = useCreateSession();
  const [day, setDay] = useState(() => localDay(new Date(Date.now() + 86_400_000).toISOString(), tz));
  const [at, setAt] = useState("07:00");
  const [minutes, setMinutes] = useState<(typeof DURATIONS)[number]["value"]>("60");
  const [focus, setFocus] = useState("");
  const [where, setWhere] = useState<(typeof WHERE)[number]["value"]>("IN_PERSON");
  const [error, setError] = useState<string | null>(null);
  const [whenError, setWhenError] = useState<string | undefined>();

  const submit = async () => {
    setError(null);
    setWhenError(undefined);
    const startsAt = localToIso(day, at, tz);
    if (!startsAt) return setWhenError("Enter a date like 2026-10-09 and a time like 07:30.");
    try {
      await create.mutateAsync({ memberId, startsAt, durationMinutes: Number(minutes), focus, deliveryMode: where });
      router.back();
    } catch (e) {
      setWhenError(fieldErrorsOf(e).startsAt);
      setError(errorMessage(e));
    }
  };

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail>
        <BandText className="text-xl font-bold">With {name}</BandText>
        <BandText faint className="text-sm">
          Times are in the gym&apos;s time zone.
        </BandText>
      </BandTail>
      <View className="gap-4 p-4">
        <FormCard icon="calendar" topic="checkins" title="When">
          <View className="flex-row gap-3">
            <View className="flex-1">
              <TextField label="Date" value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" error={whenError} />
            </View>
            <View className="w-28">
              <TextField label="Start time" value={at} onChangeText={setAt} placeholder="07:30" keyboardType="numbers-and-punctuation" />
            </View>
          </View>
          <ChipGroup label="Length" options={DURATIONS} value={minutes} onChange={setMinutes} />
        </FormCard>
        <FormCard icon="person" topic="followUps" title="Session">
          {/* Only when the gym's plan includes live sessions. */}
          {gym?.liveSessions ? <ChipGroup label="Where" options={WHERE} value={where} onChange={setWhere} /> : null}
          {where === "ONLINE" ? <Text className="text-sm text-zinc-600">{name} joins from the app. You can both join 10 minutes before the start.</Text> : null}
          <TextField label="Focus (optional)" value={focus} onChangeText={setFocus} placeholder="e.g. Squat technique" maxLength={120} />
        </FormCard>
        <FormError message={error} />
        {!online ? <FormError message="You're offline. Booking needs a connection." /> : null}
        <Button label="Book session" icon="calendar-outline" onPress={submit} loading={create.isPending} disabled={!online} />
      </View>
    </ScrollView>
  );
}
