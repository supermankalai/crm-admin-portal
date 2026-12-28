import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { colorScheme } from "nativewind";
import * as SplashScreen from "expo-splash-screen";
import AppearanceScreen from "@/app/(app)/more/appearance";
import MoreScreen from "@/app/(app)/more/index";
import { Text } from "@/components/text";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { applyTheme, THEME_KEY, useTheme } from "@/lib/theme";
import { TOKENS } from "@/lib/tokens";

jest.mock("expo-router", () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  const Stack = Object.assign(() => null, { Screen: () => null, Protected: Stub });
  return {
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    useFocusEffect: () => {},
    Stack,
    ThemeProvider: Stub,
    DefaultTheme: { dark: false, colors: {} },
    DarkTheme: { dark: true, colors: {} },
  };
});
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: jest.fn(async () => true), hideAsync: jest.fn(async () => undefined) }));
jest.mock("@/lib/push", () => ({ configurePushHandling: jest.fn(), dismissDeliveredAlerts: jest.fn(async () => undefined) }));
jest.mock("expo-image", () => ({ Image: () => null }));
// The root layout imports the stylesheet, which only Metro (NativeWind) can read.
jest.mock("../src/global.css", () => ({}));

const gym = { shop: false, slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "OWNER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } };

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** The root layout, loaded late so its module setup (theme, splash) runs inside the test. */
function loadRoot(): () => React.ReactElement {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the mocks and saved values are in place
  return require("@/app/_layout").default;
}

function Probe() {
  return <Text testID="probe">{useTheme().page}</Text>;
}

describe("Appearance", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    applyTheme("dark");
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym, gyms: [] } as never);
    global.fetch = jest.fn(async () => ({ status: 404, ok: false, json: async () => ({ error: { code: "not_found", message: "Not found" } }) })) as unknown as typeof fetch;
  });

  it("More shows an Appearance row", async () => {
    await show(<MoreScreen />);
    expect(screen.getByRole("button", { name: /^Appearance/ })).toBeTruthy();
  });

  it("Appearance offers Dark and Light with the current one ticked", async () => {
    await show(<AppearanceScreen />);
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(screen.getByRole("radio", { name: "Light" }).props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
  });

  it("choosing Light saves it and switches at once", async () => {
    await show(
      <>
        <AppearanceScreen />
        <Probe />
      </>
    );
    expect(screen.getByTestId("probe")).toHaveTextContent(TOKENS.dark.page);
    await fireEvent.press(screen.getByRole("radio", { name: "Light" }));
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_KEY)).toBe("light"));
    expect(screen.getByTestId("probe")).toHaveTextContent(TOKENS.light.page);
    expect(screen.getByRole("radio", { name: "Light" }).props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
  });
});

describe("launch", () => {
  const storageRead = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  afterEach(() => jest.mocked(AsyncStorage.getItem).mockImplementation(storageRead));
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.mocked(SplashScreen.hideAsync).mockClear();
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedOut", gym: null, gyms: [] } as never);
  });

  it("the root applies the saved theme before hiding the splash", async () => {
    const seen: string[] = [];
    jest.mocked(SplashScreen.hideAsync).mockImplementation(async () => void seen.push(colorScheme.get() ?? "none"));
    let release: (v: string | null) => void = () => {};
    const saved = new Promise<string | null>((r) => (release = r));
    jest.mocked(AsyncStorage.getItem).mockImplementation((key: string) => (key === THEME_KEY ? saved : storageRead(key)));
    const RootLayout = loadRoot();
    await render(<RootLayout />);
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    await act(async () => release("light"));
    await waitFor(() => expect(SplashScreen.hideAsync).toHaveBeenCalled());
    expect(seen[0]).toBe("light");
  });

  it("with nothing saved the app opens in Dark", async () => {
    const seen: string[] = [];
    jest.mocked(SplashScreen.hideAsync).mockImplementation(async () => void seen.push(colorScheme.get() ?? "none"));
    const RootLayout = loadRoot();
    await render(<RootLayout />);
    await waitFor(() => expect(SplashScreen.hideAsync).toHaveBeenCalled());
    expect(seen[0]).toBe("dark");
  });
});
