"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { localDate } from "@/domain/dates";
import { DEFAULT_FOLLOW_UP_TIME, FIRST_FOLLOW_UP_CHOICES, FIRST_FOLLOW_UP_NOTE, firstFollowUpDueAt, NEXT_CHOICE_LABELS, timeForToday, type FirstFollowUpChoice } from "@/domain/follow-ups";

/**
 * "Next follow-up" in the Add lead form: when to call this person first (default tomorrow at
 * 11:00), so the new enquiry shows on the app's Follow-ups list that day. Gym time.
 */
export function FirstFollowUpFields({ timezone, onChange, error }: { timezone: string; onChange: (v: { dueAt: string; note: string }) => void; error?: string }) {
  const [choice, setChoice] = useState<FirstFollowUpChoice>("TOMORROW");
  const [picked, setPicked] = useState("");
  const [time, setTime] = useState(DEFAULT_FOLLOW_UP_TIME);
  const [note, setNote] = useState("");
  const today = localDate(new Date(), timezone);

  // An empty date ("Pick a date" with none chosen) fails validation with "Choose a date and time".
  useEffect(() => onChange({ dueAt: firstFollowUpDueAt(choice, today, picked || null, time) ?? "", note }), [choice, picked, time, note, today, onChange]);

  return (
    <fieldset className="grid gap-3 rounded-xl border p-3">
      <legend className="px-1 text-sm font-medium">Next follow-up</legend>
      <Segmented label="When to call" items={FIRST_FOLLOW_UP_CHOICES.map((c) => ({ key: c, label: NEXT_CHOICE_LABELS[c] }))} active={choice} onSelect={(k) => {
          const next = k as FirstFollowUpChoice;
          // Today at a time that has already passed would be refused: move it to later today.
          if (next === "TODAY") setTime((t) => timeForToday(t, new Date(), timezone));
          setChoice(next);
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {choice === "PICK" && (
          <div className="grid gap-2">
            <Label htmlFor="lead-fu-date">Date</Label>
            <Input id="lead-fu-date" type="date" min={today} value={picked} onChange={(e) => setPicked(e.target.value)} aria-invalid={!!error} />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="lead-fu-time">Time</Label>
          <Input id="lead-fu-time" type="time" value={time} onChange={(e) => setTime(e.target.value || DEFAULT_FOLLOW_UP_TIME)} aria-invalid={!!error} />
        </div>
        <div className={choice === "PICK" ? "grid gap-2" : "grid gap-2 sm:col-span-2"}>
          <Label htmlFor="lead-fu-note">What to do (optional)</Label>
          <Input id="lead-fu-note" maxLength={200} placeholder={FIRST_FOLLOW_UP_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
