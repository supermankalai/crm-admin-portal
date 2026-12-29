import { useState } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { addDays, type DateString } from "@fitcrm/shared/domain/dates";
import { FormCard } from "@/components/blocks";
import { DayStrip } from "@/components/day-strip";
import { Text } from "@/components/text";
import { Button, FormError, TextField, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { localDay } from "@/lib/format";
import { useReferrals, useSendGuestPass } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

/** How far ahead a friend's free visit can be (the server checks the same). */
const VISIT_DAYS = 14;

/**
 * Send a guest pass: the friend's name, WhatsApp number and day, and their agreement to the gym's
 * messages. The server makes them a lead and returns the message; WhatsApp opens on this phone to send it.
 */
export default function GuestPassScreen() {
  const router = useRouter();
  const online = useOnline();
  const t = useTheme();
  const card = useCardStyle();
  const { gym } = useSession();
  const today = localDay(new Date().toISOString(), gym?.timezone ?? "UTC") as DateString;
  const referrals = useReferrals();
  const send = useSendGuestPass();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [day, setDay] = useState<DateString>(addDays(today, 1));
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [openError, setOpenError] = useState<string | null>(null);
  const r = referrals.data;

  const submit = () => {
    setErrors({});
    setOpenError(null);
    if (!agreed) return setErrors({ agreed: "Ask your friend first: the gym will message them on WhatsApp." });
    send.mutate(
      { name: name.trim(), phone: phone.trim(), visitDate: day, agreed: true },
      {
        onSuccess: async (out) => {
          await Linking.openURL(out.whatsappUrl).catch(() => setOpenError("Couldn't open WhatsApp. Is it installed? The pass is saved: the front desk will see your friend."));
          router.back();
        },
        onError: (e) => setErrors(fieldErrorsOf(e)),
      }
    );
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {r ? (
        <Text className="text-base text-muted">
          {r.passesLeft === 1 ? "1 guest pass left this month." : `${r.passesLeft} guest passes left this month.`} Your friend visits free once, on the day you choose.
        </Text>
      ) : null}
      <FormCard title="Your friend">
        <TextField label="Name" value={name} onChangeText={setName} maxLength={60} autoComplete="name" error={errors.name} />
        <TextField label="WhatsApp number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={20} error={errors.phone} />
      </FormCard>
      <FormCard title="Visit">
        <DayStrip label="Free visit on" from={today} days={VISIT_DAYS + 1} value={day} onChange={setDay} />
        <FormError message={errors.visitDate} />
      </FormCard>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        onPress={() => setAgreed((a) => !a)}
        style={card}
        className="min-h-12 flex-row items-center gap-3 rounded-2xl bg-card px-3 py-3"
      >
        <Ionicons name={agreed ? "checkbox" : "square-outline"} size={26} color={agreed ? t.good : t.muted} />
        <Text className="flex-1 text-base text-ink">{`My friend agreed to get WhatsApp messages from ${gym?.name ?? "the gym"} about the visit.`}</Text>
      </Pressable>
      <FormError message={errors.agreed ?? openError ?? (send.error && !Object.keys(errors).length ? errorMessage(send.error) : null)} />
      <View className="gap-2">
        <Button label="Send on WhatsApp" icon="logo-whatsapp" onPress={submit} loading={send.isPending} disabled={!online || (r ? r.passesLeft < 1 : false)} />
        <Text className="text-center text-[13px] text-muted">WhatsApp opens with the invite ready. You send it from your phone.</Text>
      </View>
    </ScrollView>
  );
}
