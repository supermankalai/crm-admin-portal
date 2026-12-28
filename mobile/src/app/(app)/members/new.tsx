import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { memberSchema } from "@fitcrm/shared/validation/members";
import { BandTail } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { Button, FormError, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { can } from "@/lib/staff";
import { useCreateMember } from "@/lib/staff-queries";

type Values = z.input<typeof memberSchema>;

/** Quick sign-up at the desk. Same validation as the web form; health notes stay on the web. */
export default function NewMember() {
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const create = useCreateMember();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof memberSchema>>({
    resolver: zodResolver(memberSchema),
    defaultValues: { firstName: "", lastName: "", email: "", phone: "", address: "", dateOfBirth: "", healthNotes: "", emergencyContact: { name: "", phone: "", relation: "" } },
  });
  const canSell = can(gym?.permissions, "payments.record");

  const save = (then: "profile" | "sell") =>
    form.handleSubmit(async () => {
      setError(null);
      try {
        // Validated here for instant feedback; the server parses the same schema again.
        const r = await create.mutateAsync(form.getValues());
        router.replace(then === "sell" ? { pathname: "/members/sell", params: { memberId: r.memberId } } : { pathname: "/members/[memberId]", params: { memberId: r.memberId } });
      } catch (e) {
        for (const [k, v] of Object.entries(fieldErrorsOf(e))) form.setError(k as FieldPath<Values>, { message: v });
        setError(errorMessage(e));
      }
    })();

  const field = (name: FieldPath<Values>, label: string, extra: Partial<React.ComponentProps<typeof TextField>> = {}) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field: f, fieldState }) => <TextField label={label} value={(f.value as string) ?? ""} onChangeText={f.onChange} onBlur={f.onBlur} error={fieldState.error?.message} {...extra} />}
    />
  );

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-3.5 p-4">
        <FormCard icon="person" topic="members" title="About them">
          <View className="flex-row gap-2.5">
            <View className="flex-1">{field("firstName", "First name", { autoComplete: "given-name", autoCapitalize: "words" })}</View>
            <View className="flex-1">{field("lastName", "Last name", { autoComplete: "family-name", autoCapitalize: "words" })}</View>
          </View>
          {field("dateOfBirth", "Date of birth (optional)", { placeholder: "YYYY-MM-DD", keyboardType: "numbers-and-punctuation" })}
        </FormCard>
        <FormCard icon="call" topic="checkins" title="Contact">
          {field("phone", "Phone (optional)", { keyboardType: "phone-pad", autoComplete: "tel", hint: "With country code, e.g. +91 98765 43210" })}
          {field("email", "Email (optional)", { keyboardType: "email-address", autoCapitalize: "none", autoComplete: "email" })}
        </FormCard>
        <FormCard icon="medkit" topic="dues" title="Emergency contact (optional)">
          {field("emergencyContact.name", "Name", { autoCapitalize: "words" })}
          <View className="flex-row gap-2.5">
            <View className="flex-1">{field("emergencyContact.phone", "Phone", { keyboardType: "phone-pad" })}</View>
            <View className="flex-1">{field("emergencyContact.relation", "Relation", { placeholder: "e.g. Spouse" })}</View>
          </View>
        </FormCard>
        <FormError message={error} />
        {!online ? <FormError message="You're offline. Adding a member needs a connection." /> : null}
        <View className="gap-2.5 pt-1">
          {canSell ? <Button label="Save and sell membership" icon="card-outline" onPress={() => save("sell")} loading={create.isPending} disabled={!online} /> : null}
          <Button label="Save member" variant={canSell ? "secondary" : "primary"} onPress={() => save("profile")} loading={create.isPending} disabled={!online} />
        </View>
      </View>
    </ScrollView>
  );
}
