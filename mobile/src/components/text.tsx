import { forwardRef } from "react";
import { Platform, Text as NativeText, type TextProps } from "react-native";

/**
 * Plus Jakarta Sans, the app's one font. The files are embedded by the expo-font plugin
 * (app.config.ts): on Android as one family with five weights, so `font-bold` and fontWeight
 * pick the right file; on iOS the family takes its name from the font files.
 */
export const FONT_FAMILY = Platform.OS === "ios" ? "Plus Jakarta Sans" : "PlusJakartaSans";

/** The app font as a style, for TextInput and other text that is not a Text. */
export const APP_FONT = { fontFamily: FONT_FAMILY } as const;

/** React Native's Text in the app font. Every screen imports Text from here. */
export const Text = forwardRef<NativeText, TextProps>(function Text({ style, ...props }, ref) {
  return <NativeText ref={ref} {...props} style={[APP_FONT, style]} />;
});
