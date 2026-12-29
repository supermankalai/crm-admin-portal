// First, so the motion helpers get jest.setup's reanimated mock (with useReducedMotion) before
// expo-router's testing library swaps in its own.
import { TabIcon } from "@/components/tab-icon";
import { StyleSheet, Text } from "react-native";
import { Tabs } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { fireEvent, screen } from "@testing-library/react-native";
import { NEU } from "@/lib/tokens";

/**
 * The bottom tab bar draws every icon twice (a focused and an unfocused copy) and only flips their
 * opacity, so the pill has to follow the tab's real focus, not the copy's `focused` argument.
 */
const routes = {
  _layout: () => (
    <Tabs>
      <Tabs.Screen name="home" options={{ tabBarIcon: ({ focused }) => <TabIcon name="home" focused={focused} /> }} />
      <Tabs.Screen name="more" options={{ tabBarIcon: ({ focused }) => <TabIcon name="menu" focused={focused} /> }} />
    </Tabs>
  ),
  home: () => <Text>Home screen</Text>,
  more: () => <Text>More screen</Text>,
};

describe("tab icon", () => {
  it("only the tab that is really focused draws the pill, and it moves when another tab is chosen", async () => {
    await renderRouter(routes, { initialUrl: "/home" });
    await screen.findByText("Home screen");
    expect(screen.getAllByTestId("tab-pill")).toHaveLength(1);
    // Pressed into the bar, not a filled pill.
    expect(StyleSheet.flatten(screen.getByTestId("tab-pill").props.style).boxShadow).toBe(NEU.dark.inset);
    fireEvent.press(screen.getByText("more"));
    await screen.findByText("More screen");
    expect(screen.getAllByTestId("tab-pill")).toHaveLength(1);
  });
});
