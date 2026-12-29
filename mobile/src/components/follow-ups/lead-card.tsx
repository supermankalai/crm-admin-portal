import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { localDate, localTime } from "@fitcrm/shared/domain/dates";
import { autoWhatsAppText, clock, dueChip, lastContactText, repliedHint, repliedText, whenText } from "@fitcrm/shared/domain/follow-ups";
import { LEAD_STAGE_LABELS, type LeadStage } from "@fitcrm/shared/domain/marketing";
import { InitialsAvatar } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Card, FormError } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { errorMessage } from "@/lib/errors";
import { useTheme } from "@/lib/theme";
import { toneColours } from "@/lib/tones";
import { markCallStarted, takeReturnedCall, useLeadWhatsapp, type FollowUpLead } from "@/lib/follow-up-queries";

const STAGE_TONE: Record<LeadStage, "violet" | "zinc" | "sky" | "green" | "red"> = { NEW: "violet", CONTACTED: "zinc", TRIAL_BOOKED: "sky", TRIAL_VISITED: "sky", JOINED: "green", LOST: "red" };
const CONTACT_ICON = { CALL: "call-outline", WHATSAPP: "logo-whatsapp", NOTE: "document-text-outline" } as const;

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const guestDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * One lead to call: who, when, what to do, the last automatic WhatsApp, the last contact, a reply
 * if they sent one, and Call / WhatsApp / Done. Call remembers the lead so the screen can ask how it went when the app comes back.
 */
export function LeadCard({ lead, now, tz, showUnassigned, onDone }: { lead: FollowUpLead; now: Date; tz: string; showUnassigned: boolean; onDone: (lead: FollowUpLead) => void }) {
  const t = useTheme();
  const whatsapp = useLeadWhatsapp();
  const [openError, setOpenError] = useState<string | null>(null);
  const due = new Date(lead.dueAt);
  const chip = dueChip(due, now, tz);
  const when = localDate(due, tz) === localDate(now, tz) ? clock(localTime(due, tz)) : capitalized(whenText(due, now, tz));
  const last = lead.lastContact ? { ...lead.lastContact, at: new Date(lead.lastContact.at) } : null;
  // Follow-ups part 2; a server from before it sends neither.
  const auto = lead.autoWhatsApp ? { ...lead.autoWhatsApp, at: new Date(lead.autoWhatsApp.at) } : null;
  const replied = lead.repliedAt ? new Date(lead.repliedAt) : null;
  const green = toneColours("green", t);
  // A member's guest (absent from servers before guest passes).
  const guest = lead.guestOf ?? null;
  const guestToday = guest ? guest.visitDate === localDate(now, tz) : false;
  const sky = toneColours("sky", t);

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
    <Card className="gap-3">
      <View className="flex-row items-start gap-3">
        <InitialsAvatar name={lead.name} />
        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-base font-bold text-ink">{lead.name}</Text>
            <StatusChip label={LEAD_STAGE_LABELS[lead.stage]} tone={STAGE_TONE[lead.stage]} />
            {showUnassigned && lead.unassigned ? <StatusChip label="Unassigned" tone="amber" /> : null}
            {guest ? <StatusChip label={guestToday ? "Guest today" : "Guest"} tone="sky" /> : null}
          </View>
          <Text className="text-[13px] text-muted">
            {lead.phone} · {lead.source}
          </Text>
        </View>
        <View className="items-end gap-1">
          {chip ? <StatusChip label={chip} tone={chip === "Overdue" ? "red" : "amber"} /> : null}
          <Text className={`text-[13px] font-bold ${chip === "Overdue" ? "text-bad" : "text-muted"}`}>{when}</Text>
        </View>
      </View>
      {guest ? (
        <View testID="guest-of" className="flex-row items-start gap-2.5 rounded-2xl p-3" style={{ backgroundColor: sky.bg }}>
          <Ionicons name="ticket-outline" size={18} color={sky.fg} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-sm font-bold" style={{ color: sky.fg }}>
              {`Guest of ${guest.memberName} · ${guest.memberNumber}`}
            </Text>
            <Text className="text-[13px] text-ink">{guestToday ? "Free visit today. Welcome them at the desk." : `Free visit on ${guestDay(guest.visitDate)}.`}</Text>
          </View>
        </View>
      ) : null}
      {lead.note ? <Text className="text-sm text-muted">{lead.note}</Text> : null}
      {auto ? (
        <View className="flex-row items-center gap-1.5">
          <Ionicons name="chatbubble-ellipses-outline" size={15} color={t.muted} />
          <Text className="flex-1 text-sm text-muted">{autoWhatsAppText(auto, now, tz)}</Text>
        </View>
      ) : null}
      <View className="flex-row items-center gap-1.5">
        <Ionicons name={last ? CONTACT_ICON[last.kind] : "time-outline"} size={15} color={t.muted} />
        <Text className="flex-1 text-sm text-muted">{lastContactText(last, now, tz)}</Text>
      </View>
      {replied ? (
        <View className="flex-row items-start gap-2.5 rounded-2xl p-3" style={{ backgroundColor: green.bg }}>
          <Ionicons name="chatbubble-ellipses-outline" size={18} color={green.fg} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-sm font-bold" style={{ color: green.fg }}>
              {repliedText(replied, now, tz)}
            </Text>
            <Text className="text-[13px] text-ink">{repliedHint(lead.canReadReplies ?? false)}</Text>
          </View>
        </View>
      ) : null}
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
  const { fill, onFill } = useBrand();
  const t = useTheme();
  const green = toneColours("green", t);
  const fg = tone === "brand" ? onFill : tone === "whatsapp" ? green.fg : t.ink;
  const bg = tone === "brand" ? fill : tone === "whatsapp" ? green.bg : t.subtle;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled: !!loading, busy: !!loading }}
      disabled={loading}
      onPress={onPress}
      className="min-h-12 flex-1 flex-row items-center justify-center gap-1.5 rounded-full px-1 active:opacity-80"
      style={{ backgroundColor: bg }}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Ionicons name={icon} size={18} color={fg} />}
      <Text numberOfLines={1} adjustsFontSizeToFit className="text-[15px] font-bold" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}
