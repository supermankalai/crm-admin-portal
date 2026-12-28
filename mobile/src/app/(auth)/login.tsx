import { useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { identifierSchema } from "@fitcrm/shared/api/schemas";
import { GymLogo } from "@/components/gym-header";
import { Banner, Button, FormError, TextField, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { deviceInfo } from "@/lib/device";
import { FALLBACK_BRAND } from "@/lib/colors";
import { errorMessage } from "@/lib/errors";
import { api, signIn } from "@/lib/session";

// The same identifier rule the server applies; the password is checked by the server only.
const loginFormSchema = z.object({ identifier: identifierSchema, password: z.string().min(1, "Enter your password").max(128) });
type LoginForm = z.infer<typeof loginFormSchema>;

const SIGNED_OUT_MESSAGE: Record<string, string> = {
  revoked: "You were signed out on this device. Please sign in again.",
  expired: "Your session expired. Please sign in again.",
  password_changed: "Your password was changed. Sign in with your new password.",
};

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();
  const { signedOutReason } = useSession();
  const card = useCardStyle();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<LoginForm>({ resolver: zodResolver(loginFormSchema), defaultValues: { identifier: "", password: "" } });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const r = await api.call("login", { body: { ...values, device: deviceInfo() } });
      await signIn(r);
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 bg-page">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        <View className="gap-3 px-5 pb-6">
          <GymLogo name="GymPilot" logoUrl={null} brandColor={FALLBACK_BRAND} size={56} />
          <Text accessibilityRole="header" className="text-[28px] font-extrabold leading-[34px] tracking-[-0.56px] text-ink">
            Sign in to GymPilot
          </Text>
          <Text className="text-base text-muted">Gym staff, trainers and members.</Text>
        </View>

        <View className="gap-5 px-4">
          <View style={card} className="gap-4 rounded-[22px] bg-card p-5">
            {signedOutReason && SIGNED_OUT_MESSAGE[signedOutReason] ? (
              <Banner tone="warning" icon="information-circle-outline" inline>
                {SIGNED_OUT_MESSAGE[signedOutReason]}
              </Banner>
            ) : null}
            <Controller
              control={form.control}
              name="identifier"
              render={({ field, fieldState }) => (
                <TextField
                  label="Email or phone number"
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  autoCapitalize="none"
                  autoComplete="username"
                  keyboardType="email-address"
                  textContentType="username"
                  testID="login-identifier"
                />
              )}
            />
            <Controller
              control={form.control}
              name="password"
              render={({ field, fieldState }) => (
                <TextField
                  label="Password"
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  secureTextEntry
                  secureToggle
                  autoComplete="current-password"
                  textContentType="password"
                  onSubmitEditing={submit}
                  testID="login-password"
                />
              )}
            />
            <FormError message={error ?? (online ? null : "You're offline. Connect to the internet to sign in.")} />
            <Button label="Sign in" onPress={submit} loading={form.formState.isSubmitting} disabled={!online} testID="login-submit" />
          </View>

          <View className="gap-2">
            <Button label="Email or text me a code instead" variant="secondary" icon="mail-outline" onPress={() => router.push("/otp")} />
            <Button label="I have an invite from my gym" variant="secondary" icon="ticket-outline" onPress={() => router.push("/invite")} />
          </View>

          <Text className="text-center text-xs text-muted">
            Powered by{" "}
            <Text accessibilityRole="link" className="font-medium" onPress={() => void Linking.openURL("https://aatralx.com")}>
              Aatralx.com
            </Text>
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
