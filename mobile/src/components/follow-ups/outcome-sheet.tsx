import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { addDays, isDateString, localDate } from "@fitcrm/shared/domain/dates";
import {
  CALL_OUTCOME_LABELS,
  clock,
  DAY_OFFSETS,
  dayText,
  defaultChoice,
  defaultTime,
  laterToday,
  NEXT_CHOICE_LABELS,
  outcomesFor,
  savedText,
  type CallOutcome,
  type NextChoice,
} from "@fitcrm/shared/domain/follow-ups";
import { Button, ChipGroup, FormError, TextField } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useRecordOutcome, type CallLead } from "@/lib/follow-up-queries";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const FOLLOW_UP_OUTCOMES: readonly CallOutcome[] = ["TALKED", "NO_ANSWER", "BUSY"];
/** A trial is for a day, from tomorrow: one booked for today would be due again at once (its reminder is 10:00 that day). */
const TRIAL_CHOICES: readonly NextChoice[] = ["TOMORROW", "IN_3_DAYS", "NEXT_WEEK", "PICK"];

/**
 * After a call (or Done): what happened, and when to call next. Saving is one request; the server
 * either does all of it or none, and its refusal (read-only gym, a past time, a trial it can't
 * book) shows here with the sheet still open.
 */
export function OutcomeSheet({ lead, from, onClose, onSaved }: { lead: CallLead; from: "call" | "done"; onClose: () => void; onSaved: (text: string) => void }) {
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const [now] = useState(() => new Date());
  const later = laterToday(now, tz);
  const today = localDate(now, tz);
  const baseTime = defaultTime(lead.dated ? new Date(lead.dueAt) : null, tz);

  const [outcome, setOutcome] = useState<CallOutcome>();
  const [choice, setChoice] = useState<NextChoice>("TOMORROW");
  const [time, setTime] = useState(baseTime);
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useRecordOutcome();

  const trial = outcome === "TRIAL";
  const needsFollowUp = !!outcome && FOLLOW_UP_OUTCOMES.includes(outcome);
  const choices: readonly NextChoice[] = trial ? TRIAL_CHOICES : [...(later ? (["LATER_TODAY"] as const) : []), "TOMORROW", "IN_3_DAYS", "NEXT_WEEK", "PICK"];

  // "Later today" comes with its own time; leaving it goes back to the usual time.
  const choose = (next: NextChoice) => {
    if (next === "LATER_TODAY" && later) setTime(later.time);
    else if (choice === "LATER_TODAY") setTime(baseTime);
    setChoice(next);
  };
  const pickOutcome = (next: CallOutcome) => {
    setOutcome(next);
    setProblem(null);
    choose(defaultChoice(next, !!later));
  };

  const date = choice === "LATER_TODAY" ? (later?.date ?? today) : choice === "PICK" ? picked.trim() : addDays(today, DAY_OFFSETS[choice]);
  const dateOk = isDateString(date);
  const summary = !dateOk ? null : trial ? `Trial on ${dayText(date)}` : needsFollowUp ? `Next call: ${dayText(date)}${HHMM.test(time) ? `, ${clock(time)}` : ""}` : null;

  const submit = async () => {
    if (!outcome) return;
    setProblem(null);
    if ((needsFollowUp || trial) && !dateOk) return setProblem("Enter the date as YYYY-MM-DD, for example 2027-01-05.");
    if (needsFollowUp && !HHMM.test(time)) return setProblem("Enter the time as HH:MM, for example 18:30.");
    try {
      const r = await save.mutateAsync({
        leadId: lead.id,
        body: { outcome, dueAt: needsFollowUp ? `${date}T${time}` : null, trialDate: trial ? date : null, note: note.trim() || undefined, fromCall: from === "call" },
      });
      onSaved(savedText({ nextFollowUpAt: r.nextFollowUpAt ? new Date(r.nextFollowUpAt) : null, trialStartDate: r.trialStartDate, lost: r.lost }, lead.firstName, tz));
      onClose();
    } catch {
      // the server's message shows below
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1">
        <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-black/40" />
        <View className="max-h-[90%] rounded-t-3xl bg-white dark:bg-zinc-900">
          <ScrollView contentContainerClassName="gap-4 p-5 pb-10" keyboardShouldPersistTaps="handled">
            <View className="gap-1">
              <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                {from === "call" ? "How did the call go?" : "What happened?"}
              </Text>
              <Text className="text-base text-zinc-600 dark:text-zinc-400">{lead.name}</Text>
            </View>
            <ChipGroup<CallOutcome | undefined> label="Outcome" options={outcomesFor(lead.stage).map((o) => ({ value: o, label: CALL_OUTCOME_LABELS[o] }))} value={outcome} onChange={(o) => o && pickOutcome(o)} />
            {needsFollowUp || trial ? (
              <>
                <ChipGroup<NextChoice> label={trial ? "Trial day" : "Next follow-up"} options={choices.map((c) => ({ value: c, label: NEXT_CHOICE_LABELS[c] }))} value={choice} onChange={choose} />
                <View className="flex-row gap-3">
                  {choice === "PICK" ? (
                    <View className="flex-1">
                      <TextField label="Date" value={picked} onChangeText={setPicked} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
                    </View>
                  ) : null}
                  {needsFollowUp ? (
                    <View className="flex-1">
                      <TextField label="Time" value={time} onChangeText={setTime} placeholder="HH:MM" keyboardType="numbers-and-punctuation" hint="24-hour time" />
                    </View>
                  ) : null}
                </View>
                {summary ? <Text className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{summary}</Text> : null}
              </>
            ) : null}
            {outcome === "NOT_INTERESTED" ? <Text className="text-base text-zinc-700 dark:text-zinc-300">The lead moves to Lost. You can reopen it on the web.</Text> : null}
            <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="What they said" multiline maxLength={500} />
            <FormError message={problem ?? (save.error ? errorMessage(save.error) : null)} />
            <Button label="Save" disabled={!outcome} loading={save.isPending} onPress={() => void submit()} />
            <Button label="Cancel" variant="ghost" onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
