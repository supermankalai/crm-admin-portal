import { colorScheme } from "nativewind";
import { DefaultTheme } from "expo-router";

/**
 * The app is light only, whatever the phone's own setting (the owner's call: the dark look was
 * poor). `dark:` classes never apply, navigation uses its light theme and the status bar uses
 * dark text.
 */
export const navigationTheme = DefaultTheme;

export function forceLightTheme() {
  colorScheme.set("light");
}
