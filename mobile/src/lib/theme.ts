import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { TOKENS, type ThemeName, type Tokens } from "./tokens";

/**
 * Dark or Light. Dark is the default for everyone; the choice made under More → Appearance is
 * saved on this phone (not the account) and applied at launch, before the splash screen hides.
 * colorScheme.set() switches the CSS variables behind the colour classes; useTheme() gives the
 * same colours to code that needs raw values.
 */
export const THEME_KEY = "gympilot.theme";

let current: ThemeName = "dark";
const listeners = new Set<() => void>();

export function applyTheme(name: ThemeName) {
  colorScheme.set(name);
  if (name === current) return;
  current = name;
  for (const l of listeners) l();
}

export function getTheme(): ThemeName {
  return current;
}

/** Reads the saved choice (Dark when there is none or it can't be read) and applies it. */
export async function loadTheme(): Promise<ThemeName> {
  let name: ThemeName = "dark";
  try {
    if ((await AsyncStorage.getItem(THEME_KEY)) === "light") name = "light";
  } catch {
    // Unreadable storage: keep the default.
  }
  applyTheme(name);
  return name;
}

/** Applies a theme now and remembers it on this phone. */
export async function setTheme(name: ThemeName) {
  applyTheme(name);
  try {
    await AsyncStorage.setItem(THEME_KEY, name);
  } catch {
    // Not saved: the theme still applies until the app restarts.
  }
}

const THEMED: Record<ThemeName, Tokens & { name: ThemeName }> = {
  dark: { ...TOKENS.dark, name: "dark" },
  light: { ...TOKENS.light, name: "light" },
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The current theme's colours as raw values (icons, navigation, charts, inline styles). */
export function useTheme(): Tokens & { name: ThemeName } {
  return THEMED[useSyncExternalStore(subscribe, getTheme, getTheme)];
}

/** React Navigation's colours (headers, screen backgrounds behind transitions). */
export function navigationThemeFor(name: ThemeName): Theme {
  const t = TOKENS[name];
  const base = name === "dark" ? DarkTheme : DefaultTheme;
  return { ...base, dark: name === "dark", colors: { ...base.colors, background: t.page, card: t.card, text: t.ink, border: t.line, primary: t.ink, notification: t.badge } };
}

/** @deprecated Replaced by applyTheme/loadTheme in the root layout (Task 5). */
export const navigationTheme = DefaultTheme;

/** @deprecated Replaced by applyTheme/loadTheme in the root layout (Task 5). */
export function forceLightTheme() {
  colorScheme.set("light");
}
