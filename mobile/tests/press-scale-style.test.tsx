import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Button } from "@/components/ui";
import { deriveBrand } from "@/lib/colors";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { applyTheme } from "@/lib/theme";

/**
 * The stock Reanimated jest mock hands back plain style objects, which hid a phone-only bug: on a
 * device, `useAnimatedStyle` returns a handle ({ viewDescriptors, initial, ... }) and Reanimated's
 * animated component swaps any style object that carries `viewDescriptors` for the handle's
 * animated values (node_modules/react-native-reanimated/src/createAnimatedComponent/PropsFilter.tsx).
 * NativeWind merged that handle into the button's own style object, so the swap threw away the
 * background, the row layout and the padding of every PressScale button.
 *
 * This mock reproduces both real behaviours, so the test fails the way the phone did.
 */
jest.mock("react-native-reanimated", () => {
  // jest.mock factories run before imports, so they must require lazily.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const React = require("react");
  const mock = require("react-native-reanimated/mock");
  /* eslint-enable @typescript-eslint/no-require-imports */
  // Plain createElement, read so NativeWind's Babel plugin leaves it alone: Reanimated renders its
  // child the same way.
  const mockCreateElement = Reflect.get(React, "createElement");
  const flatten = (style: unknown): unknown[] => (Array.isArray(style) ? style.flatMap(flatten) : [style]);
  type MockHandle = { viewDescriptors: object; initial: { value: object } };
  const isHandle = (s: unknown): s is MockHandle => !!s && typeof s === "object" && "viewDescriptors" in s;
  const createAnimatedComponent = (Component: React.ComponentType<{ style?: unknown }>) =>
    React.forwardRef(function MockAnimatedComponent(props: { style?: unknown }, ref: unknown) {
      const style = flatten(props.style).map((s) => (isHandle(s) ? { ...s.initial.value } : s));
      return mockCreateElement(Component, { ...props, style, ref });
    });
  const useAnimatedStyle = (updater: () => object) => {
    const handle = React.useRef(null);
    if (!handle.current) handle.current = { viewDescriptors: { add() {}, remove() {}, has: () => false }, initial: { value: updater(), updater }, styleUpdaterContainer: { current: undefined } };
    return handle.current;
  };
  return {
    ...mock,
    __esModule: true,
    useReducedMotion: () => false,
    useAnimatedStyle,
    createAnimatedComponent,
    default: { ...mock.default, createAnimatedComponent },
  };
});
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));

const ORANGE = "#EA580C";
const gym = { shop: false, slug: "run-fit", name: "Run & Fit", brandColor: ORANGE, logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } };

describe("PressScale with Reanimated's real style handling", () => {
  beforeEach(() => {
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym, gyms: [] } as never);
    applyTheme("dark");
  });

  it("a primary button keeps its gym-colour background on the phone", async () => {
    await render(<Button label="Join the online class" icon="videocam-outline" onPress={() => {}} />);
    const style = StyleSheet.flatten(screen.getByRole("button", { name: "Join the online class" }).props.style);
    expect(style.backgroundColor).toBe(deriveBrand(ORANGE, "dark").fill);
  });

  it("the press animation still reaches the button", async () => {
    await render(<Button label="Sign in" onPress={() => {}} />);
    const style = StyleSheet.flatten(screen.getByRole("button", { name: "Sign in" }).props.style);
    expect(style.transform).toEqual([{ scale: 1 }]);
  });
});
