import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams } from "expo-router";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { ResponseOf } from "@fitcrm/shared/api/contract";
import { inviteTokenSchema } from "@fitcrm/shared/api/schemas";
import { newPasswordSchema } from "@fitcrm/shared/validation/auth";
import { GymLogo } from "@/components/gym-header";
import { Button, FormError, TextField, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { FALLBACK_BRAND } from "@/lib/colors";
import { deviceInfo } from "@/lib/device";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { api, signIn } from "@/lib/session";

type Invite = ResponseOf<"inviteLookup">;

const tokenFormSchema = z.object({ token: inviteTokenSchema });
const newAccountSchema = z
  .object({ name: z.string().trim().min(2, "Enter your name").max(80), password: newPasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });
const existingSchema = z.object({ password: z.string().min(1, "Enter your password").max(128) });

const STATE_TEXT = {
  expired: "This invite has expired. Ask your gym for a new one.",
  used: "This invite has already been used. Sign in instead.",
  revoked: "This invite was withdrawn. Ask your gym for a new one.",
} as const;

/** Accept a member app invite: a link from email/SMS, or a code from the front desk. */
export default function InviteScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const online = useOnline();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [token, setToken] = useState<string>(params.token ?? "");
  const [error, setError] = useState<string | null>(null);
  // Front-desk codes making a new account: confirm the invited email/phone first.
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | undefined>();
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const card = useCardStyle();
  const tokenForm = useForm<z.infer<typeof tokenFormSchema>>({ resolver: zodResolver(tokenFormSchema), defaultValues: { token: params.token ?? "" } });
  const newForm = useForm<z.infer<typeof newAccountSchema>>({ resolver: zodResolver(newAccountSchema), defaultValues: { name: "", password: "", confirm: "" } });
  const existingForm = useForm<z.infer<typeof existingSchema>>({ resolver: zodResolver(existingSchema), defaultValues: { password: "" } });

  const lookup = tokenForm.handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await api.call("inviteLookup", { body: { token: v.token } });
      setToken(v.token);
      setInvite(r);
      newForm.setValue("name", r.firstName);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  const sendCode = async () => {
    setError(null);
    setSending(true);
    try {
      const r = await api.call("inviteSendCode", { body: { token } });
      setCodeSentTo(r.destination);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const redeem = async (password: string, name?: string) => {
    setError(null);
    setCodeError(undefined);
    try {
      const verificationCode = invite?.needsVerification ? code.trim() : undefined;
      await signIn(await api.call("inviteRedeem", { body: { token, password, name, verificationCode, device: deviceInfo() } }));
    } catch (e) {
      const fields = fieldErrorsOf(e);
      if (fields.password) newForm.setError("password", { message: fields.password });
      if (fields.verificationCode) setCodeError(fields.verificationCode);
      setError(errorMessage(e));
    }
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <View className="px-5 pb-1 pt-4">
        <GymLogo name="GymPilot" logoUrl={null} brandColor={FALLBACK_BRAND} size={56} />
      </View>
      <View className="p-4">
        <View style={card} className="gap-5 rounded-[22px] bg-card p-5">
          {!invite ? (
            <>
              <Text className="text-base text-muted">Enter the code from the front desk (like WELC-OME2), or open the link your gym sent you.</Text>
              <Controller
                control={tokenForm.control}
                name="token"
                render={({ field, fieldState }) => <TextField label="Invite code" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} autoCapitalize="characters" autoCorrect={false} />}
              />
              <FormError message={error} />
              <Button label="Continue" onPress={lookup} loading={tokenForm.formState.isSubmitting} disabled={!online} />
            </>
          ) : invite.state !== "valid" ? (
            <>
              <FormError message={STATE_TEXT[invite.state]} />
              <Button label="Try another code" variant="secondary" onPress={() => setInvite(null)} />
            </>
          ) : (
            <>
              <View className="flex-row items-center gap-3 rounded-2xl bg-subtle p-4">
                <GymLogo name={invite.gym.name} logoUrl={null} brandColor={invite.gym.brandColor} size={44} round />
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-muted">Joining</Text>
                  <Text accessibilityRole="header" className="text-xl font-bold text-ink">
                    {invite.gym.name}
                  </Text>
                  <Text className="mt-0.5 text-sm text-muted">Invited: {invite.destination}</Text>
                </View>
              </View>
              {invite.hasAccount ? (
                <>
                  <Text className="text-base text-muted">You already have a GymPilot account. Enter its password to connect this membership.</Text>
                  <Controller
                    control={existingForm.control}
                    name="password"
                    render={({ field, fieldState }) => <TextField label="Your password" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} secureTextEntry secureToggle autoComplete="current-password" />}
                  />
                  <FormError message={error} />
                  <Button label="Connect membership" onPress={existingForm.handleSubmit((v) => redeem(v.password))} loading={existingForm.formState.isSubmitting} disabled={!online} />
                </>
              ) : (
                <>
                  <Controller control={newForm.control} name="name" render={({ field, fieldState }) => <TextField label="Your name" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} autoComplete="name" />} />
                  <Controller
                    control={newForm.control}
                    name="password"
                    render={({ field, fieldState }) => (
                      <TextField label="Choose a password" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} secureTextEntry secureToggle autoComplete="new-password" hint="At least 10 characters with upper and lower case letters and a number." />
                    )}
                  />
                  <Controller control={newForm.control} name="confirm" render={({ field, fieldState }) => <TextField label="Confirm password" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} secureTextEntry autoComplete="new-password" />} />
                  {invite.needsVerification ? (
                    <View className="gap-3 rounded-2xl bg-subtle p-4">
                      <Text className="text-base text-ink">To make sure it&apos;s you, we&apos;ll send a 6-digit code to {invite.destination}.</Text>
                      <Button label={codeSentTo ? "Send a new code" : "Send code"} variant="soft" icon="mail-outline" onPress={sendCode} loading={sending} disabled={!online} />
                      {codeSentTo ? <Text accessibilityRole="alert" className="text-sm text-muted">Code sent to {codeSentTo}.</Text> : null}
                      <TextField label="Code" value={code} onChangeText={setCode} error={codeError} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} />
                    </View>
                  ) : null}
                  <FormError message={error} />
                  <Button label="Create account" onPress={newForm.handleSubmit((v) => redeem(v.password, v.name))} loading={newForm.formState.isSubmitting} disabled={!online || (invite.needsVerification && code.trim().length !== 6)} />
                </>
              )}
            </>
          )}
        </View>
      </View>
    </ScrollView>
  );
}
