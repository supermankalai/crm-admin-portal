import { useState } from "react";
import { View } from "react-native";
import { InitialsAvatar } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Button, FormError, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { date } from "@/lib/format";
import { useApproveFreeze, useDeclineFreeze, type StaffFreezeRequest } from "@/lib/staff-queries";

/**
 * A member's freeze request on Alerts: how long and from when, why, the plan's new end date and
 * whether it fits the plan's freeze days, with Approve and Decline (the member sees the reason).
 */
export function FreezeRequestRow({ r, today, first }: { r: StaffFreezeRequest; today: string; first: boolean }) {
  const online = useOnline();
  const approve = useApproveFreeze();
  const decline = useDeclineFreeze();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const from = r.startDate < today ? today : r.startDate;
  const left = Math.max(r.maxDays - r.usedDays, 0);
  const busy = approve.isPending || decline.isPending;

  const sendDecline = () => {
    setNoteError(null);
    if (note.trim().length < 2) return setNoteError("Say why, so the member knows.");
    decline.mutate({ requestId: r.id, note: note.trim() }, { onError: (e) => setNoteError(fieldErrorsOf(e).note ?? errorMessage(e)) });
  };

  return (
    <View testID={`freeze-request-${r.id}`} className={`gap-3 px-4 py-3 ${first ? "" : "border-t border-line"}`}>
      <View className="flex-row items-start gap-3">
        <InitialsAvatar name={r.memberName} size={40} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
            {r.memberName}
          </Text>
          <Text className="text-[13px] text-muted">{`${r.days} ${r.days === 1 ? "day" : "days"} from ${date(from)} · ${r.reasonLabel}${r.note ? `: "${r.note}"` : ""}`}</Text>
          <Text className="text-[13px] text-ink">{`${r.planName} ends ${date(r.endDate)} → ${date(r.newEndDate)}`}</Text>
        </View>
        {r.problem ? <StatusChip label="Can't approve" tone="red" /> : r.overLimit ? <StatusChip label="Over limit" tone="amber" /> : <StatusChip label="Fits plan" tone="green" />}
      </View>
      {r.problem ? (
        <Text className="text-[13px] text-bad">{r.problem}</Text>
      ) : r.overLimit ? (
        <Text className="text-[13px] text-warn">{`More than the ${left} of ${r.maxDays} freeze days left. You can still approve.`}</Text>
      ) : null}
      {declining ? (
        <View className="gap-2">
          <TextField label="Reason the member will see" value={note} onChangeText={setNote} maxLength={200} error={noteError ?? undefined} />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button label="Back" variant="secondary" compact onPress={() => setDeclining(false)} disabled={busy} />
            </View>
            <View className="flex-1">
              <Button label="Decline" variant="danger" compact a11yLabel={`Decline ${r.memberName}'s freeze`} onPress={sendDecline} loading={decline.isPending} disabled={!online} />
            </View>
          </View>
        </View>
      ) : (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button label="Decline" variant="secondary" compact a11yLabel={`Decline ${r.memberName}'s freeze`} onPress={() => setDeclining(true)} disabled={busy} />
          </View>
          <View className="flex-1">
            <Button label="Approve" icon="checkmark" compact a11yLabel={`Approve ${r.memberName}'s freeze`} onPress={() => approve.mutate(r.id)} loading={approve.isPending} disabled={!online || !!r.problem || busy} />
          </View>
        </View>
      )}
      <FormError message={approve.error ? errorMessage(approve.error) : null} />
    </View>
  );
}
