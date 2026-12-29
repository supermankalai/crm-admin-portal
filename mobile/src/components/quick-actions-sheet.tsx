import { Modal, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter, type Href } from "expo-router";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { onColor } from "@/lib/colors";
import { liveHref } from "@/lib/live";
import { useTheme } from "@/lib/theme";
import { openInMore } from "@/nav/more-links";
import { quickActionsFor, type QuickAction, type QuickData } from "@/nav/quick-actions";
import { useRaisedStyle, useWellStyle } from "./neu";

const COLUMNS = 3;

/**
 * Quick actions: the role's shortcuts as a grid of raised tiles, sliding up from the round button in
 * the middle of the bottom bar. The first tile is the role's main job, in the gym colour; a number
 * on a tile is how many are waiting. Tapping a tile closes the sheet and opens that screen.
 */
export function QuickActionsSheet({ open, onClose, onRenew, data }: { open: boolean; onClose: () => void; onRenew: () => void; data: QuickData }) {
  const { gym } = useSession();
  const router = useRouter();
  const { accent } = useBrand();
  const raised = useRaisedStyle("small");
  if (!gym) return null;
  const actions = quickActionsFor(gym, data);
  const rows: (QuickAction | null)[][] = [];
  for (let i = 0; i < actions.length; i += COLUMNS) {
    const row: (QuickAction | null)[] = actions.slice(i, i + COLUMNS);
    while (row.length < COLUMNS) row.push(null);
    rows.push(row);
  }

  const go = (a: QuickAction) => {
    onClose();
    switch (a.to.kind) {
      case "route":
        return router.push(a.to.href as Href);
      case "more":
        return openInMore(router, a.to.href as Href);
      case "renew":
        return onRenew();
      case "live":
        return router.push(liveHref(a.to.link));
    }
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-scrim" />
      <View className="gap-4 rounded-t-[32px] bg-card px-5 pb-6 pt-3" style={{ boxShadow: "0 -14px 40px rgba(0,0,0,0.45)" }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-1.5 w-11 self-center rounded-full bg-subtle" />
        <Text accessibilityRole="header" className="text-[22px] font-extrabold text-ink">
          Quick actions
        </Text>
        <View className="gap-3">
          {rows.map((row, r) => (
            <View key={r} className="flex-row gap-3">
              {row.map((a, c) => (a ? <Tile key={a.key} action={a} onPress={() => go(a)} /> : <View key={`gap-${c}`} className="flex-1" />))}
            </View>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close quick actions"
          onPress={onClose}
          hitSlop={8}
          style={raised}
          className="mt-1 h-14 w-14 items-center justify-center self-center rounded-full bg-card"
        >
          <Ionicons name="close" size={26} color={accent} />
        </Pressable>
      </View>
    </Modal>
  );
}

function Tile({ action: a, onPress }: { action: QuickAction; onPress: () => void }) {
  const { accent } = useBrand();
  const t = useTheme();
  const raised = useRaisedStyle("small");
  const well = useWellStyle();
  const ink = onColor(accent);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a.badge ? `${a.label}, ${a.badge} waiting` : a.label}
      onPress={onPress}
      style={raised}
      className="min-h-[104px] flex-1 items-center justify-center gap-2.5 rounded-[22px] bg-card px-1.5 py-3 active:opacity-80"
    >
      <View style={a.primary ? { backgroundColor: accent } : well} className="h-12 w-12 items-center justify-center rounded-full">
        <Ionicons name={a.icon} size={22} color={a.primary ? ink : t.ink} />
      </View>
      <Text numberOfLines={2} className="text-center text-[13px] font-semibold leading-4 text-ink">
        {a.label}
      </Text>
      {a.badge ? (
        <View style={{ backgroundColor: accent }} className="absolute right-2.5 top-2.5 h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5">
          <Text style={{ color: ink }} className="text-xs font-extrabold">
            {a.badge > 99 ? "99+" : a.badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
