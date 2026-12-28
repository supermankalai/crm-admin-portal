import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { CountUp, Entrance, PressScale, __resetMotionForTests } from "@/components/motion";
import { Text } from "@/components/text";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

describe("motion", () => {
  beforeEach(() => {
    __resetMotionForTests();
    jest.mocked(useReducedMotion).mockReturnValue(false);
  });
  afterEach(() => jest.useRealTimers());

  it("CountUp ends on the real value and is labelled with it", async () => {
    jest.useFakeTimers();
    await render(<CountUp value={7869} format={inr} playKey="t1" />);
    expect(screen.getByLabelText(inr(7869))).toBeTruthy();
    expect(screen.queryByText(inr(7869))).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.getByText(inr(7869))).toBeTruthy();
  });

  it("CountUp shows the final value at once when reduce-motion is on", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await render(<CountUp value={7869} format={inr} playKey="t2" />);
    expect(screen.getByText(inr(7869))).toBeTruthy();
  });

  it("CountUp plays once per session per key", async () => {
    jest.useFakeTimers();
    const first = await render(<CountUp value={42} format={String} playKey="t3" />);
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    await first.unmount();
    await render(<CountUp value={42} format={String} playKey="t3" />);
    expect(screen.getByText("42")).toBeTruthy();
  });

  it("CountUp jumps straight to a new value after it has played (refresh)", async () => {
    jest.useFakeTimers();
    const view = await render(<CountUp value={10} format={String} playKey="t4" />);
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    await view.rerender(<CountUp value={25} format={String} playKey="t4" />);
    expect(screen.getByText("25")).toBeTruthy();
  });

  it("Entrance renders its children with no delay when reduce-motion is on", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await render(
      <Entrance index={2} playKey="e1" testID="block">
        <Text>Hello</Text>
      </Entrance>
    );
    expect(screen.getByText("Hello")).toBeTruthy();
    const style = StyleSheet.flatten(screen.getByTestId("block").props.style) ?? {};
    expect(style.opacity ?? 1).toBe(1);
  });

  it("PressScale passes onPress and accessibility props through", async () => {
    const onPress = jest.fn();
    await render(
      <PressScale accessibilityRole="button" accessibilityLabel="Renew plan" onPress={onPress}>
        <Text>Renew</Text>
      </PressScale>
    );
    await fireEvent.press(screen.getByRole("button", { name: "Renew plan" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
