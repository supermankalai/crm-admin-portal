import { useEffect, useState } from "react";
import { Tabs, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { RenewSheet } from "@/components/home/renew-sheet";
import { QuickActionsSheet } from "@/components/quick-actions-sheet";
import { QuickButton } from "@/components/quick-button";
import { TabIcon } from "@/components/tab-icon";
import { Text } from "@/components/text";
import { useSession } from "@/hooks/use-session";
import { onColor } from "@/lib/colors";
import { useUnreadCount } from "@/lib/inbox-queries";
import { useQuickData } from "@/lib/quick-data";
import { liveHref } from "@/lib/live";
import { firstTimeHandled, gymOfResponse, liveOfResponse, onAlertTapped, registerForPush, type NotificationResponse } from "@/lib/push";
import { selectGym, session } from "@/lib/session";
import { useBrand } from "@/hooks/use-brand";
import { useTheme } from "@/lib/theme";
import { NEU } from "@/lib/tokens";
import { routesFor, screenOrder, TAB_META, tabScreenExtras, tabsFor } from "@/nav/tabs";
import { openInMore } from "@/nav/more-links";

/**
 * Bottom tabs change with the role in the selected gym. Other roles' tabs are protected routes:
 * not shown and not reachable by deep link. (The server checks every request anyway.) The middle of
 * the bar is the round Quick actions button, which opens the role's shortcuts over the screen.
 */
export default function AppTabs() {
  const { gym } = useSession();
  const t = useTheme();
  const { accent } = useBrand();
  const router = useRouter();
  const visible = tabsFor(gym?.role, gym);
  const allowed = routesFor(gym?.role, gym);
  const unread = useUnreadCount();
  const slug = gym?.slug;
  const order = screenOrder(gym?.role, gym);
  const [quickOpen, setQuickOpen] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const quick = useQuickData(quickOpen);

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
    <>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: t.muted,
        // The bar is the page colour with a soft raised edge; the chosen tab is pressed into it (TabIcon).
        tabBarStyle: { backgroundColor: t.tabbar, borderTopWidth: 0, boxShadow: NEU[t.name].raisedSmall },
        tabBarBadgeStyle: { backgroundColor: t.badge, color: onColor(t.badge), fontSize: 11, fontWeight: "700" },
      }}
    >
      {order.map((key) => (
        <Tabs.Protected key={key} guard={allowed.includes(key)}>
          <Tabs.Screen
            name={key}
            options={key === "quick" ? {
              title: TAB_META.quick.title,
              tabBarAccessibilityLabel: TAB_META.quick.title,
              // The slot draws the round button and opens the sheet; it never navigates.
              tabBarButton: () => <QuickButton onPress={() => setQuickOpen(true)} />,
            } : {
              ...tabScreenExtras(key),
              title: TAB_META[key].title,
              // Allowed but without a tab button (see EXTRA_ROUTES_BY_ROLE).
              href: visible.includes(key) ? undefined : null,
              tabBarAccessibilityLabel: key === "more" && unread ? `${TAB_META[key].title}, ${unread} unread notifications` : TAB_META[key].title,
              tabBarBadge: key === "more" && unread ? (unread > 99 ? "99+" : unread) : undefined,
              tabBarIcon: ({ focused }) => <TabIcon name={(focused ? TAB_META[key].iconActive : TAB_META[key].icon) as keyof typeof Ionicons.glyphMap} focused={focused} />,
              tabBarLabel: ({ focused, children }) => (
                <Text style={{ fontSize: 12, marginTop: 2, fontWeight: focused ? "800" : "600", color: focused ? accent : t.muted }}>{children}</Text>
              ),
            }}
          />
        </Tabs.Protected>
      ))}
    </Tabs>
    <QuickActionsSheet open={quickOpen} onClose={() => setQuickOpen(false)} onRenew={() => setRenewing(true)} data={quick} />
    {gym?.role === "MEMBER" ? <RenewSheet open={renewing} hasPlan={quick.hasPlan} onClose={() => setRenewing(false)} /> : null}
    </>
  );
}
