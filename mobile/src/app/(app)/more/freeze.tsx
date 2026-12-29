import { useState } from "react";
import { ScrollView } from "react-native";
import { addDays, type DateString } from "@fitcrm/shared/domain/dates";
import { FREEZE_REQUEST_LIMITS } from "@fitcrm/shared/domain/membership";
import { FREEZE_REASON_LABELS, FREEZE_REASONS, type FreezeReason } from "@fitcrm/shared/validation/guest-freeze";
import { FormCard } from "@/components/blocks";
import { DayStrip } from "@/components/day-strip";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Button, Card, ChipGroup, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { date, localDay } from "@/lib/format";
import { useCancelFreezeRequest, useFreezeInfo, useRequestFreeze } from "@/lib/member-queries";

const LENGTHS = ["7", "15", "30", "other"] as const;
type Length = (typeof LENGTHS)[number];

/**
 * Freeze my plan: the member asks, the gym's owner or manager decides. Shows the plan's freeze days
 * left and the new end date before sending; a request waiting for the gym can be cancelled.
 */
export default function FreezeScreen() {
  const online = useOnline();
  const { gym } = useSession();
  const today = localDay(new Date().toISOString(), gym?.timezone ?? "UTC") as DateString;
  const q = useFreezeInfo();
  const ask = useRequestFreeze();
  const cancel = useCancelFreezeRequest();
  const [start, setStart] = useState<DateString>(addDays(today, 1));
  const [length, setLength] = useState<Length>("7");
  const [other, setOther] = useState("");
  const [reason, setReason] = useState<FreezeReason>("TRAVEL");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const info = q.data;
  const days = length === "other" ? Number.parseInt(other, 10) : Number(length);
  const validDays = Number.isInteger(days) && days >= 1 && days <= FREEZE_REQUEST_LIMITS.maxDays;
  const m = info?.membership ?? null;
  const left = m ? Math.max(m.maxDays - m.usedDays, 0) : 0;

  const send = () => {
    setErrors({});
    if (!validDays) return setErrors({ days: `Choose 1 to ${FREEZE_REQUEST_LIMITS.maxDays} days.` });
    ask.mutate(
      { startDate: start, days, reason, note: note.trim() || null },
      { onError: (e) => setErrors(fieldErrorsOf(e)) }
    );
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {q.isPending ? (
        <Card className="gap-2">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton />
        </Card>
      ) : !info ? (
        <FormError message={errorMessage(q.error)} />
      ) : !m ? (
        <EmptyState icon="snow-outline" title="Nothing to freeze" description={info.blocked ?? "You don't have a plan to freeze."} />
      ) : info.pending ? (
        <Card className="gap-3" testID="freeze-pending">
          <StatusChip label="Waiting for the gym" tone="amber" dot />
          <Text className="text-lg font-bold text-ink">
            {`Freeze for ${info.pending.days} ${info.pending.days === 1 ? "day" : "days"} from ${date(info.pending.startDate)}`}
          </Text>
          <Text className="text-base text-muted">{`If the gym approves, ${m.planName} ends ${date(info.pending.newEndDate)} instead of ${date(m.endDate)}. You'll get a notification either way.`}</Text>
          <FormError message={cancel.error ? errorMessage(cancel.error) : null} />
          <Button label="Cancel request" variant="secondary" icon="close-outline" onPress={() => cancel.mutate(info.pending!.id)} loading={cancel.isPending} disabled={!online} />
        </Card>
      ) : (
        <>
          <Card className="gap-1">
            <Text className="text-lg font-bold text-ink">{m.planName}</Text>
            <Text className="text-base text-muted">{`Ends ${date(m.endDate)} · ${left} of ${m.maxDays} freeze days left`}</Text>
            {info.frozen ? <Text className="text-base text-muted">{`Already frozen ${date(info.frozen.from)} to ${date(info.frozen.to)}`}</Text> : null}
          </Card>
          {info.blocked ? (
            <FormError message={info.blocked} />
          ) : (
            <>
              <FormCard title="When">
                <DayStrip label="Freeze from" from={today} days={FREEZE_REQUEST_LIMITS.maxDaysAhead + 1} value={start} onChange={setStart} />
                <ChipGroup label="For how long" options={LENGTHS.map((l) => ({ value: l, label: l === "other" ? "Other" : `${l} days` }))} value={length} onChange={setLength} />
                {length === "other" ? <TextField label="Days" value={other} onChangeText={(v) => setOther(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={2} /> : null}
                <FormError message={errors.days ?? errors.startDate} />
              </FormCard>
              <FormCard title="Why">
                <ChipGroup a11yLabel="Reason" options={FREEZE_REASONS.map((r) => ({ value: r, label: FREEZE_REASON_LABELS[r] }))} value={reason} onChange={setReason} />
                <TextField label="Note for the gym (optional)" value={note} onChangeText={setNote} maxLength={200} multiline error={errors.note} />
              </FormCard>
              {validDays ? (
                <Card className="gap-1" testID="freeze-preview">
                  <Text className="text-base font-semibold text-ink">{`Your plan would end ${date(addDays(m.endDate, days))} instead of ${date(m.endDate)}.`}</Text>
                  <Text className="text-sm text-muted">{`Back on ${date(addDays(start, days))}. Check-in stays off while frozen.`}</Text>
                  {days > left ? <Text className="text-sm text-warn">{`That's more than the ${left} freeze days your plan has left. The gym decides.`}</Text> : null}
                </Card>
              ) : null}
              <FormError message={ask.error && !Object.keys(errors).length ? errorMessage(ask.error) : null} />
              <Button label="Send request" icon="send-outline" onPress={send} loading={ask.isPending} disabled={!online} />
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
