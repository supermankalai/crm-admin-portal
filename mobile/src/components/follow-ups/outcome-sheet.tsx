import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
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
import { StatusChip } from "@/components/status-chip";
import { Button, ChipGroup, FormError, TextField } from "@/components/ui";
import type { Tone } from "@/lib/palette";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useRecordOutcome, type CallLead } from "@/lib/follow-up-queries";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Outcome chips are coloured by what they mean. */
const OUTCOME_TONE: Record<CallOutcome, Tone> = { TALKED: "green", NO_ANSWER: "zinc", BUSY: "amber", TRIAL: "sky", NOT_INTERESTED: "red" };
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
        <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-zinc-900/55" />
        <View className="max-h-[90%] rounded-t-[28px] bg-white">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="mt-2.5 h-1 w-10 self-center rounded-full bg-zinc-300" />
          <ScrollView contentContainerClassName="gap-4 px-5 pb-10 pt-3" keyboardShouldPersistTaps="handled">
            <View className="gap-1">
              <Text accessibilityRole="header" className="text-[21px] font-bold text-zinc-900">
                {from === "call" ? "How did the call go?" : "What happened?"}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <Text className="text-[15px] text-zinc-700">{lead.name}</Text>
                {lead.stage === "NEW" ? <StatusChip label="New" tone="violet" /> : null}
              </View>
            </View>
            <ChipGroup<CallOutcome | undefined> label="Outcome" options={outcomesFor(lead.stage).map((o) => ({ value: o, label: CALL_OUTCOME_LABELS[o], tone: OUTCOME_TONE[o] }))} value={outcome} onChange={(o) => o && pickOutcome(o)} />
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
                {summary ? (
                  <View className="min-h-12 justify-center rounded-xl bg-violet-100 px-3 py-2">
                    <Text className="text-sm font-medium text-violet-900">{summary}</Text>
                  </View>
                ) : null}
              </>
            ) : null}
            {outcome === "NOT_INTERESTED" ? <Text className="text-base text-zinc-700">The lead moves to Lost. You can reopen it on the web.</Text> : null}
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
