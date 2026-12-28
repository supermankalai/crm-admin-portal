import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * One config, three environments (APP_ENV = development | staging | production, set per EAS
 * build profile or in your shell). Only public values go in here: the API URL and identifiers.
 * There are no secrets in the app bundle.
 */
// On EAS every build profile sets APP_ENV (eas.json). Refuse to build without it rather than
// silently producing a development build (plain HTTP allowed) for a store or tester release.
if (process.env.EAS_BUILD === "true" && !process.env.APP_ENV) throw new Error("APP_ENV must be set for EAS builds (see eas.json).");
const APP_ENV = (process.env.APP_ENV ?? "development") as "development" | "staging" | "production";
if (!["development", "staging", "production"].includes(APP_ENV)) throw new Error(`Unknown APP_ENV "${APP_ENV}".`);
const suffix = APP_ENV === "production" ? "" : `.${APP_ENV === "staging" ? "staging" : "dev"}`;
const nameSuffix = APP_ENV === "production" ? "" : APP_ENV === "staging" ? " (Staging)" : " (Dev)";
const androidPackage = `com.kangagympilot.member${suffix}`;

/**
 * Android push through Firebase: the build includes google-services.json (default
 * ../firebase/google-services.json, or GOOGLE_SERVICES_JSON) only if it has an Android app for
 * this build's package. Otherwise the build still works, with push turned off, and says why.
 * The file holds public client identifiers, not secrets.
 */
function googleServicesFor(pkg: string): string | null {
  const file = path.resolve(__dirname, process.env.GOOGLE_SERVICES_JSON ?? "../firebase/google-services.json");
  if (!existsSync(file)) return null;
  try {
    const json = JSON.parse(readFileSync(file, "utf8")) as { client?: { client_info?: { android_client_info?: { package_name?: string } } }[] };
    if (json.client?.some((c) => c.client_info?.android_client_info?.package_name === pkg)) return path.relative(__dirname, file).split(path.sep).join("/");
    console.warn(`[app.config] ${path.basename(file)} has no Android app "${pkg}". Add it in the Firebase console and download the file again; until then this build has no push alerts.`);
  } catch {
    console.warn(`[app.config] ${file} isn't valid JSON; this build has no push alerts.`);
  }
  return null;
}
const googleServicesFile = googleServicesFor(androidPackage);

const CAMERA_TEXT = "Allow $(PRODUCT_NAME) to use the camera to scan check-in QR codes, take progress photos and show you in online training sessions.";
// Plus Jakarta Sans, embedded at build time. On Android the five weights form one family, so
// fontWeight picks the right file (src/components/text.tsx sets the family on every Text).
const JAKARTA = "./node_modules/@expo-google-fonts/plus-jakarta-sans";
const FONT_WEIGHTS = [
  [400, "400Regular"],
  [500, "500Medium"],
  [600, "600SemiBold"],
  [700, "700Bold"],
  [800, "800ExtraBold"],
] as const;
const fontPath = (file: string) => `${JAKARTA}/${file}/PlusJakartaSans_${file}.ttf`;
const MICROPHONE_TEXT = "Allow $(PRODUCT_NAME) to use the microphone in online training sessions and live classes.";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: `GymPilot${nameSuffix}`,
  // Your Expo account or organisation (set EXPO_OWNER), used by EAS.
  ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
  slug: "fitcrm",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "fitcrm",
  // Dark first (no white flash at launch); the app then applies the theme chosen under More →
  // Appearance (src/lib/theme.ts).
  userInterfaceStyle: "dark",
  backgroundColor: "#0B0B0C",
  ios: {
    bundleIdentifier: `com.kangagympilot.member${suffix}`,
    supportsTablet: true,
    infoPlist: {
      // Production builds talk HTTPS only (no ATS exceptions are added for any environment).
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: androidPackage,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      backgroundColor: "#0b1220",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    // Don't back up app data to the cloud: tokens in SecureStore can't be decrypted after restore.
    allowBackup: false,
    predictiveBackGestureEnabled: false,
    // Video calls don't draw over other apps; keep this sensitive permission out of the build.
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW"],
  },
  web: { output: "static", favicon: "./assets/images/favicon.png" },
  plugins: [
    "expo-router",
    [
      "expo-font",
      {
        android: { fonts: [{ fontFamily: "PlusJakartaSans", fontDefinitions: FONT_WEIGHTS.map(([weight, file]) => ({ path: fontPath(file), weight })) }] },
        ios: { fonts: FONT_WEIGHTS.map(([, file]) => fontPath(file)) },
      },
    ],
    ["expo-splash-screen", { backgroundColor: "#0B0B0C", image: "./assets/images/splash-icon.png", imageWidth: 200 }],
    ["expo-secure-store", { configureAndroidBackup: true, faceIDPermission: "Allow $(PRODUCT_NAME) to use Face ID to unlock the app." }],
    // Camera for scanning members' QR codes at the front desk, and camera and microphone for live
    // sessions (video calls, never recorded). Every plugin that touches these permissions gets the
    // same texts, or the last one to run would overwrite (or, with false, remove) them.
    ["expo-camera", { cameraPermission: CAMERA_TEXT, microphonePermission: MICROPHONE_TEXT, recordAudioAndroid: false }],
    // Progress photos: from the camera or the photo library (videos aren't allowed).
    ["expo-image-picker", { photosPermission: "Allow $(PRODUCT_NAME) to choose progress photos from your library.", cameraPermission: CAMERA_TEXT, microphonePermission: MICROPHONE_TEXT }],
    // Push alerts: Android needs a notification channel and a small monochrome icon.
    ["expo-notifications", { icon: "./assets/images/android-icon-monochrome.png", color: "#ea580c", defaultChannel: "default" }],
    ["expo-local-authentication", { faceIDPermission: "Allow $(PRODUCT_NAME) to use Face ID to unlock the app." }],
    // Live sessions (online PT and classes) over LiveKit: WebRTC with camera and microphone, the
    // call audio routed like a phone call. Listed after expo-camera so these permission texts win.
    ["@livekit/react-native-expo-plugin", { android: { audioType: "communication" } }],
    [
      "@config-plugins/react-native-webrtc",
      {
        cameraPermission: CAMERA_TEXT,
        microphonePermission: MICROPHONE_TEXT,
      },
    ],
    [
      "expo-build-properties",
      {
        // Plain HTTP only in development builds, so a phone can reach your PC's LAN IP.
        android: { usesCleartextTraffic: APP_ENV === "development" },
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: {
    appEnv: APP_ENV,
    // How Android devices get push alerts: "fcm" (Firebase, when this build includes
    // google-services.json) or "expo" (Expo's push service, needs the EAS project id below).
    pushTransport: googleServicesFile ? "fcm" : "expo",
    // The EAS project (from `eas init`): links cloud builds to it and lets Expo issue push tokens.
    // It's a public identifier, not a secret. EAS_PROJECT_ID overrides it (e.g. for a fork).
    eas: { projectId: process.env.EAS_PROJECT_ID ?? "7d0a6003-00a5-403c-9bee-b5655f234f02" },
  },
});
