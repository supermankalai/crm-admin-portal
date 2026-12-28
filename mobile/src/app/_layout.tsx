import "../global.css";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/text";
import { Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as Application from "expo-application";
import { LockScreen } from "@/components/lock-screen";
import { useAppLock } from "@/hooks/use-app-lock";
import { useSession } from "@/hooks/use-session";
import { apiConfig } from "@/lib/config";
import { clearAllCaches, connectQueryToDevice, forgetGym, persister, queryClient, shouldPersist } from "@/lib/query";
import { secure } from "@/lib/secure";
import { configurePushHandling, dismissDeliveredAlerts } from "@/lib/push";
import { bootstrap, session } from "@/lib/session";
import { applyTheme, loadTheme, navigationThemeFor, useTheme } from "@/lib/theme";

// Dark until the saved choice is read (the splash screen stays up until then).
applyTheme("dark");
void SplashScreen.preventAutoHideAsync();
configurePushHandling();

// Wipe caches on sign-out/revocation; drop a gym's cached data when leaving it.
session.onReset(clearAllCaches);
// Notifications already delivered belong to the person signing out.
session.onReset(dismissDeliveredAlerts);
session.onLeaveGym(forgetGym);

export default function RootLayout() {
  const s = useSession();
  const covered = useAppLock();
  const theme = useTheme().name;
  const [themeReady, setThemeReady] = useState(false);

  useEffect(() => connectQueryToDevice(), []);
  useEffect(() => {
    void (async () => {
      const prefs = await secure.getPrefs();
      await bootstrap({ lockOnStart: prefs.biometrics });
    })();
  }, []);
  useEffect(() => {
    void loadTheme().then(() => setThemeReady(true));
  }, []);
  // The splash hides once the session is known and the saved theme applied: no flash of the other theme.
  useEffect(() => {
    if (s.phase !== "booting" && themeReady) void SplashScreen.hideAsync();
  }, [s.phase, themeReady]);

  if (!apiConfig.ok) {
    return (
      <View className="flex-1 items-center justify-center bg-page p-8">
        <Text accessibilityRole="header" className="mb-2 text-xl font-bold text-ink">
          App not configured
        </Text>
        <Text className="text-center text-base text-muted">{apiConfig.error}</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister,
          maxAge: 24 * 60 * 60_000,
          buster: Application.nativeApplicationVersion ?? "dev",
          dehydrateOptions: { shouldDehydrateQuery: shouldPersist },
        }}
      >
        <ThemeProvider value={navigationThemeFor(theme)}>
          {/* Every screen sits on the page colour: light icons on Dark, dark icons on Light. */}
          <StatusBar style={theme === "dark" ? "light" : "dark"} />
          {s.phase === "booting" ? (
            <View className="flex-1 bg-page" />
          ) : s.locked ? (
            // Nothing behind the lock is mounted: no screens, modals, queries or token refresh.
            <LockScreen />
          ) : (
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Protected guard={s.phase === "signedOut"}>
                <Stack.Screen name="(auth)" />
              </Stack.Protected>
              <Stack.Protected guard={s.phase === "signedIn" && !s.gym}>
                <Stack.Screen name="select-gym" />
              </Stack.Protected>
              <Stack.Protected guard={s.phase === "signedIn" && !!s.gym}>
                <Stack.Screen name="(app)" />
                {/* Online classes and PT sessions (LiveKit video). */}
                <Stack.Screen name="live/[kind]/[sessionId]" options={{ presentation: "fullScreenModal", gestureEnabled: false }} />
              </Stack.Protected>
              <Stack.Screen name="app/invite/[token]" />
            </Stack>
          )}
          {covered && !s.locked ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="absolute inset-0 bg-page" /> : null}
        </ThemeProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}
