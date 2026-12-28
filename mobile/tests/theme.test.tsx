import appConfig from "../app.config";
import { tabScreenExtras } from "@/nav/tabs";

jest.mock("expo-router", () => ({ DefaultTheme: { dark: false, colors: { background: "rgb(242, 242, 242)" } }, DarkTheme: { dark: true, colors: {} } }));

/**
 * The app opens in Dark (the owner's call, 2026-12-28); Light is a choice under More. The native
 * window and splash are dark too, so nothing flashes white at launch.
 */
describe("dark by default", () => {
  it("asks the phone for the dark look first", () => {
    expect(appConfig({ config: {} } as never).userInterfaceStyle).toBe("dark");
  });

  it("dark splash and window background", () => {
    const config = appConfig({ config: {} } as never);
    const splash = (config.plugins ?? []).find((p) => Array.isArray(p) && p[0] === "expo-splash-screen") as [string, { backgroundColor: string }];
    expect(splash[1].backgroundColor).toBe("#0B0B0C");
    expect(config.backgroundColor).toBe("#0B0B0C");
  });
});

describe("tabs", () => {
  it("the More tab goes back to its menu when you leave it (Studio opened from Home doesn't stick)", () => {
    expect(tabScreenExtras("more")).toEqual({ popToTopOnBlur: true });
    expect(tabScreenExtras("home")).toEqual({});
  });
});
