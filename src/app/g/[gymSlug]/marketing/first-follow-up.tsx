"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { localDate } from "@/domain/dates";
import { DEFAULT_FOLLOW_UP_TIME, FIRST_FOLLOW_UP_CHOICES, FIRST_FOLLOW_UP_NOTE, firstFollowUpDueAt, NEXT_CHOICE_LABELS, timeForToday, type FirstFollowUpChoice } from "@/domain/follow-ups";

/** "Let WhatsApp follow up first": no call date; WhatsApp sends First reply and the reminders, then a call task if nobody answers. */
const WHATSAPP_FIRST = "WHATSAPP";
type Choice = FirstFollowUpChoice | typeof WHATSAPP_FIRST;

/**
 * "Next follow-up" in the Add lead form: when to call this person first (default tomorrow at
 * 11:00), so the new enquiry shows on the app's Follow-ups list that day. Gym time.
 *
 * With `whatsappFirst` (they agreed to WhatsApp messages and First reply goes out by itself),
 * "Let WhatsApp follow up first" comes first and is the default; it saves no follow-up (null).
 */
export function FirstFollowUpFields({
  timezone,
  whatsappFirst = false,
  onChange,
  error,
}: {
  timezone: string;
  whatsappFirst?: boolean;
  onChange: (v: { dueAt: string; note: string } | null) => void;
  error?: string;
}) {
  // WhatsApp first is the default whenever it is offered; a day staff pick wins.
  const [chosen, setChoice] = useState<Choice>(WHATSAPP_FIRST);
  const choice: Choice = chosen === WHATSAPP_FIRST && !whatsappFirst ? "TOMORROW" : chosen;
  const [picked, setPicked] = useState("");
  const [time, setTime] = useState(DEFAULT_FOLLOW_UP_TIME);
  const [note, setNote] = useState("");
  const today = localDate(new Date(), timezone);

  // An empty date ("Pick a date" with none chosen) fails validation with "Choose a date and time".
  useEffect(
    () => onChange(choice === WHATSAPP_FIRST ? null : { dueAt: firstFollowUpDueAt(choice, today, picked || null, time) ?? "", note }),
    [choice, picked, time, note, today, onChange]
  );

  const items = [
    ...(whatsappFirst ? [{ key: WHATSAPP_FIRST, label: "Let WhatsApp follow up first" }] : []),
    ...FIRST_FOLLOW_UP_CHOICES.map((c) => ({ key: c, label: NEXT_CHOICE_LABELS[c] })),
  ];

  return (
    <fieldset className="grid gap-3 rounded-xl border p-3">
      <legend className="px-1 text-sm font-medium">Next follow-up</legend>
      <Segmented
        label="When to call"
        items={items}
        active={choice}
        onSelect={(k) => {
          const next = k as Choice;
          // Today at a time that has already passed would be refused: move it to later today.
          if (next === "TODAY") setTime((t) => timeForToday(t, new Date(), timezone));
          setChoice(next);
        }}
      />
      {choice === WHATSAPP_FIRST ? (
        <p className="text-sm text-muted-foreground">No call date for now. If they don&apos;t reply to WhatsApp, a call task comes on day 4.</p>
      ) : (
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
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
