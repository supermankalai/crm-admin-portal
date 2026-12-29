import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { LEAD_GOAL_LABELS, LEAD_GOALS, LEAD_SOURCE_LABELS, type LeadGoal } from "@fitcrm/shared/domain/marketing";
import { PHONE_ENQUIRY_SOURCES } from "@fitcrm/shared/validation/marketing";
import { BandTail } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { Text } from "@/components/text";
import { Button, ChipGroup, FormError, TextField, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { useCreateLead } from "@/lib/staff-queries";
import { useTheme } from "@/lib/theme";

type Source = (typeof PHONE_ENQUIRY_SOURCES)[number];
const SOURCES = PHONE_ENQUIRY_SOURCES.map((value) => ({ value, label: LEAD_SOURCE_LABELS[value] }));
const GOALS: { value: LeadGoal | undefined; label: string }[] = [{ value: undefined, label: "Not asked" }, ...LEAD_GOALS.map((value) => ({ value, label: LEAD_GOAL_LABELS[value] }))];

/**
 * Add enquiry (Quick actions): the person at the desk or on the phone, where they heard of the gym
 * and what they want. It becomes a lead assigned to you and shows on Follow-ups. A referral needs
 * the member who referred them, so it stays on the web's Add lead form.
 */
export default function NewEnquiry() {
  const router = useRouter();
  const online = useOnline();
  const t = useTheme();
  const card = useCardStyle();
  const { gym } = useSession();
  const create = useCreateLead();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState<Source>("WALK_IN");
  const [goal, setGoal] = useState<LeadGoal | undefined>(undefined);
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<{ name: string; existing: boolean } | null>(null);

  const reset = () => {
    setFirstName("");
    setLastName("");
    setPhone("");
    setSource("WALK_IN");
    setGoal(undefined);
    setNote("");
    setAgreed(false);
    setErrors({});
    setSaved(null);
    create.reset();
  };

  const submit = () => {
    setErrors({});
    create.mutate(
      { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), source, goal, note: note.trim(), whatsappAgreed: agreed },
      { onSuccess: (r) => setSaved({ name: firstName.trim(), existing: r.existing }), onError: (e) => setErrors(fieldErrorsOf(e)) }
    );
  };

  if (saved) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10">
        <BandTail />
        <View style={card} className="m-4 items-center gap-3 rounded-[22px] bg-card p-6">
          <Ionicons name={saved.existing ? "information-circle-outline" : "checkmark-circle-outline"} size={44} color={saved.existing ? t.muted : t.good} />
          <Text accessibilityRole="header" className="text-xl font-extrabold text-ink">
            {saved.existing ? "Already an enquiry" : "Enquiry saved"}
          </Text>
          <Text className="text-center text-base text-muted">
            {saved.existing ? `${saved.name} already had an open enquiry. We noted that they asked again.` : `${saved.name} is on Follow-ups, assigned to you.`}
          </Text>
        </View>
        <View className="gap-2.5 px-4">
          <Button label="Open follow-ups" icon="call-outline" onPress={() => router.replace("/followups")} />
          <Button label="Add another" variant="secondary" onPress={reset} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-3.5 p-4">
        <FormCard title="About them">
          <View className="flex-row gap-2.5">
            <View className="flex-1">
              <TextField label="First name" value={firstName} onChangeText={setFirstName} maxLength={60} autoCapitalize="words" autoComplete="given-name" error={errors.firstName} />
            </View>
            <View className="flex-1">
              <TextField label="Last name (optional)" value={lastName} onChangeText={setLastName} maxLength={60} autoCapitalize="words" autoComplete="family-name" error={errors.lastName} />
            </View>
          </View>
          <TextField label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={20} hint="With country code if not Indian, e.g. +971 50 123 4567" error={errors.phone} />
        </FormCard>
        <FormCard title="How they heard of the gym">
          <ChipGroup a11yLabel="How they heard of the gym" options={SOURCES} value={source} onChange={setSource} />
        </FormCard>
        <FormCard title="What they want">
          <ChipGroup a11yLabel="What they want" options={GOALS} value={goal} onChange={setGoal} />
          <TextField label="Note (optional)" value={note} onChangeText={setNote} maxLength={1000} multiline placeholder="e.g. Prefers mornings, asked about PT" error={errors.note} />
        </FormCard>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          onPress={() => setAgreed((a) => !a)}
          style={card}
          className="min-h-12 flex-row items-center gap-3 rounded-2xl bg-card px-3 py-3"
        >
          <Ionicons name={agreed ? "checkbox" : "square-outline"} size={26} color={agreed ? t.good : t.muted} />
          <Text className="flex-1 text-base text-ink">{`They agreed to get WhatsApp messages from ${gym?.name ?? "the gym"}`}</Text>
        </Pressable>
        <FormError message={create.error && !Object.keys(errors).length ? errorMessage(create.error) : null} />
        {!online ? <FormError message="You're offline. Adding an enquiry needs a connection." /> : null}
        <Button label="Save enquiry" icon="checkmark-outline" onPress={submit} loading={create.isPending} disabled={!online} />
      </View>
    </ScrollView>
  );
}
