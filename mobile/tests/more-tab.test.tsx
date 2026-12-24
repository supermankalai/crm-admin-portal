import { Text } from "react-native";
import { Stack, Tabs, router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { act, fireEvent, screen } from "@testing-library/react-native";
import * as moreLayout from "@/app/(app)/more/_layout";
import { tabScreenExtras } from "@/nav/tabs";
import { openInMore } from "@/nav/more-links";

/**
 * The bug the owner hit: on a fresh launch, Home → Studio, then tapping the More tab showed Studio
 * again instead of the More menu (with no way back). The More stack has to start from its menu
 * even when a screen inside it is the first thing opened.
 */
const MoreStack = () => <Stack />;
Object.assign(MoreStack, { unstable_settings: (moreLayout as { unstable_settings?: unknown }).unstable_settings });

const routes = {
  _layout: () => (
    <Tabs>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="more" options={tabScreenExtras("more")} />
    </Tabs>
  ),
  home: () => <Text>Home screen</Text>,
  "more/_layout": MoreStack,
  "more/index": () => <Text>More menu</Text>,
  "more/studio/index": () => <Text>Studio screen</Text>,
  "more/announcements": () => <Text>Announcements screen</Text>,
};

// One sequence: expo-router keeps its navigation store between renders in the same file.
describe("More tab", () => {
  it("opens on its menu after Studio was opened from Home on a fresh launch, and back goes to the menu", async () => {
    await renderRouter(routes, { initialUrl: "/home" });
    expect(await screen.findByText("Home screen")).toBeTruthy();

    await act(async () => openInMore(router, "/more/studio"));
    expect(await screen.findByText("Studio screen")).toBeTruthy();

    // Tap the tab buttons, like the member does.
    fireEvent.press(screen.getByText("home"));
    await screen.findByText("Home screen");
    fireEvent.press(screen.getByText("more"));
    expect(await screen.findByText("More menu")).toBeTruthy();
    expect(screen.queryByText("Studio screen")).toBeNull();

    // Studio opened from Home again: back goes to the More menu, not nowhere.
    fireEvent.press(screen.getByText("home"));
    await screen.findByText("Home screen");
    await act(async () => openInMore(router, "/more/studio"));
    await screen.findByText("Studio screen");
    await act(async () => router.back());
    expect(await screen.findByText("More menu")).toBeTruthy();
  });
});
