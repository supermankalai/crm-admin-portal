import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { localDate, localTime } from "@fitcrm/shared/domain/dates";
import { clock, dueChip, lastContactText, whenText } from "@fitcrm/shared/domain/follow-ups";
import { LEAD_STAGE_LABELS, type LeadStage } from "@fitcrm/shared/domain/marketing";
import { StatusChip } from "@/components/status-chip";
import { Card, FormError } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { errorMessage } from "@/lib/errors";
import { markCallStarted, takeReturnedCall, useLeadWhatsapp, type FollowUpLead } from "@/lib/follow-up-queries";

const STAGE_TONE: Record<LeadStage, "zinc" | "sky" | "green" | "red"> = { NEW: "zinc", CONTACTED: "zinc", TRIAL_BOOKED: "sky", TRIAL_VISITED: "sky", JOINED: "green", LOST: "red" };
const CONTACT_ICON = { CALL: "call-outline", WHATSAPP: "logo-whatsapp", NOTE: "document-text-outline" } as const;

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One lead to call: who, when, what to do, the last contact, and Call / WhatsApp / Done.
 * Call remembers the lead so the screen can ask how it went when the app comes back.
 */
export function LeadCard({ lead, now, tz, showUnassigned, onDone }: { lead: FollowUpLead; now: Date; tz: string; showUnassigned: boolean; onDone: (lead: FollowUpLead) => void }) {
  const whatsapp = useLeadWhatsapp();
  const [openError, setOpenError] = useState<string | null>(null);
  const due = new Date(lead.dueAt);
  const chip = dueChip(due, now, tz);
  const when = localDate(due, tz) === localDate(now, tz) ? clock(localTime(due, tz)) : capitalized(whenText(due, now, tz));
  const last = lead.lastContact ? { ...lead.lastContact, at: new Date(lead.lastContact.at) } : null;

  const call = () => {
    setOpenError(null);
    markCallStarted(lead.id, Date.now(), lead);
    Linking.openURL(`tel:${lead.phone.replace(/[^\d+]/g, "")}`).catch(() => {
      takeReturnedCall(); // no call happened, so nothing to ask about
      setOpenError("Couldn't open the phone app.");
    });
  };

  const chat = async () => {
    setOpenError(null);
    let waUrl: string | null;
    try {
      ({ waUrl } = await whatsapp.mutateAsync(lead.id));
    } catch {
      return; // the server's message shows below
    }
    if (!waUrl) return setOpenError("This number can't be opened in WhatsApp.");
    await Linking.openURL(waUrl).catch(() => setOpenError("Couldn't open WhatsApp. Is it installed?"));
  };

  return (
    <Card className="gap-2.5 p-3.5">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-base font-bold text-zinc-900 dark:text-zinc-50">{lead.name}</Text>
            <StatusChip label={LEAD_STAGE_LABELS[lead.stage]} tone={STAGE_TONE[lead.stage]} />
            {showUnassigned && lead.unassigned ? <StatusChip label="Unassigned" tone="amber" /> : null}
          </View>
          <Text className="text-sm text-zinc-600 dark:text-zinc-400">
            {lead.phone} · {lead.source}
          </Text>
        </View>
        <View className="items-end gap-1">
          {chip ? <StatusChip label={chip} tone={chip === "Overdue" ? "red" : "amber"} /> : null}
          <Text className={`text-sm font-medium ${chip === "Overdue" ? "text-red-700 dark:text-red-400" : "text-zinc-700 dark:text-zinc-300"}`}>{when}</Text>
        </View>
      </View>
      {lead.note ? <Text className="text-sm text-zinc-700 dark:text-zinc-300">{lead.note}</Text> : null}
      <View className="flex-row items-center gap-1.5">
        <Ionicons name={last ? CONTACT_ICON[last.kind] : "time-outline"} size={15} color="#71717a" />
        <Text className="flex-1 text-sm text-zinc-600 dark:text-zinc-400">{lastContactText(last, now, tz)}</Text>
      </View>
      <FormError message={whatsapp.error ? errorMessage(whatsapp.error) : openError} />
      <View className="flex-row gap-2">
        <CardButton label="Call" a11yLabel={`Call ${lead.name}`} icon="call-outline" tone="brand" onPress={call} />
        <CardButton label="WhatsApp" a11yLabel={`WhatsApp ${lead.name}`} icon="logo-whatsapp" tone="whatsapp" loading={whatsapp.isPending} onPress={() => void chat()} />
        <CardButton label="Done" a11yLabel={`Done with ${lead.name}`} icon="checkmark" tone="plain" onPress={() => onDone(lead)} />
      </View>
    </Card>
  );
}

/** A compact button: three fit side by side on a small phone. */
function CardButton({ label, a11yLabel, icon, tone, loading, onPress }: { label: string; a11yLabel: string; icon: "call-outline" | "logo-whatsapp" | "checkmark"; tone: "brand" | "whatsapp" | "plain"; loading?: boolean; onPress: () => void }) {
  const { brand, onBrand } = useBrand();
  const fg = tone === "brand" ? onBrand : tone === "whatsapp" ? "#15803d" : "#18181b";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled: !!loading, busy: !!loading }}
      disabled={loading}
      onPress={onPress}
      className={`min-h-12 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border px-1 active:opacity-80 ${tone === "brand" ? "" : "border-zinc-300 bg-white dark:border-zinc-600 dark:bg-zinc-900"}`}
      style={tone === "brand" ? { backgroundColor: brand, borderColor: brand } : undefined}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Ionicons name={icon} size={18} color={fg} />}
      <Text numberOfLines={1} adjustsFontSizeToFit className="text-[15px] font-bold" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}
