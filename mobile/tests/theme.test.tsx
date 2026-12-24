import { colorScheme } from "nativewind";
import appConfig from "../app.config";
import { forceLightTheme, navigationTheme } from "@/lib/theme";
import { tabScreenExtras } from "@/nav/tabs";

jest.mock("expo-router", () => ({ DefaultTheme: { dark: false, colors: { background: "rgb(242, 242, 242)" } }, DarkTheme: { dark: true, colors: {} } }));

/**
 * The member app is light only (the owner's call: the dark look was poor), whatever the phone's
 * own setting, and the More tab always opens on its menu.
 */
describe("light theme", () => {
  it("asks the phone for the light look", () => {
    expect(appConfig({ config: {} } as never).userInterfaceStyle).toBe("light");
  });

  it("forces light styling even when the phone is in dark mode", () => {
    colorScheme.set("dark");
    forceLightTheme();
    expect(colorScheme.get()).toBe("light");
    expect(navigationTheme.dark).toBe(false);
  });
});

describe("tabs", () => {
  it("the More tab goes back to its menu when you leave it (Studio opened from Home doesn't stick)", () => {
    expect(tabScreenExtras("more")).toEqual({ popToTopOnBlur: true });
    expect(tabScreenExtras("home")).toEqual({});
  });
});
