import { useEffect } from "react";
import { Tabs, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { TabIcon } from "@/components/tab-icon";
import { Text } from "@/components/text";
import { useSession } from "@/hooks/use-session";
import { onColor } from "@/lib/colors";
import { useUnreadCount } from "@/lib/inbox-queries";
import { liveHref } from "@/lib/live";
import { firstTimeHandled, gymOfResponse, liveOfResponse, onAlertTapped, registerForPush, type NotificationResponse } from "@/lib/push";
import { selectGym, session } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { ALL_TABS, routesFor, TAB_META, tabScreenExtras, tabsFor } from "@/nav/tabs";
import { openInMore } from "@/nav/more-links";

/**
 * Bottom tabs change with the role in the selected gym. Other roles' tabs are protected routes:
 * not shown and not reachable by deep link. (The server checks every request anyway.)
 */
export default function AppTabs() {
  const { gym } = useSession();
  const t = useTheme();
  const router = useRouter();
  const visible = tabsFor(gym?.role, gym);
  const allowed = routesFor(gym?.role, gym);
  const unread = useUnreadCount();
  const slug = gym?.slug;

  // Register this device for push in the selected gym (silently: never prompts here).
  useEffect(() => {
    if (slug) void registerForPush({ ask: false });
  }, [slug]);

  // A tapped alert opens the inbox — of its own gym, switching first if needed — or, for an online
  // session about to start, its call (the server checks the person may join).
  useEffect(() => {
    const open = async (response: NotificationResponse) => {
      if (!firstTimeHandled(response)) return;
      const target = gymOfResponse(response);
      // The payload is untrusted: only switch to a gym this person can actually use.
      if (target && target !== slug && session.getState().gyms.some((g) => g.slug === target && g.appAccess.allowed)) await selectGym(target).catch(() => undefined);
      const live = liveOfResponse(response);
      if (live) router.push(liveHref(live));
      else openInMore(router, "/more/notifications");
    };
    return onAlertTapped((r) => void open(r));
  }, [router, slug]);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.ink,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.tabbar, borderTopColor: t.line },
        tabBarBadgeStyle: { backgroundColor: t.badge, color: onColor(t.badge), fontSize: 11, fontWeight: "700" },
      }}
    >
      {ALL_TABS.map((key) => (
        <Tabs.Protected key={key} guard={allowed.includes(key)}>
          <Tabs.Screen
            name={key}
            options={{
              ...tabScreenExtras(key),
              title: TAB_META[key].title,
              // Allowed but without a tab button (see EXTRA_ROUTES_BY_ROLE).
              href: visible.includes(key) ? undefined : null,
              tabBarAccessibilityLabel: key === "more" && unread ? `${TAB_META[key].title}, ${unread} unread notifications` : TAB_META[key].title,
              tabBarBadge: key === "more" && unread ? (unread > 99 ? "99+" : unread) : undefined,
              tabBarIcon: ({ focused }) => <TabIcon name={(focused ? TAB_META[key].iconActive : TAB_META[key].icon) as keyof typeof Ionicons.glyphMap} focused={focused} />,
              tabBarLabel: ({ focused, children }) => (
                <Text style={{ fontSize: 12, marginTop: 2, fontWeight: focused ? "800" : "600", color: focused ? t.ink : t.muted }}>{children}</Text>
              ),
            }}
          />
        </Tabs.Protected>
      ))}
    </Tabs>
  );
}
