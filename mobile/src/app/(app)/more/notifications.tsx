import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { Button, EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime } from "@/lib/format";
import { targetRoute, useInbox, useReadAll, useReadNotification, type InboxItem } from "@/lib/inbox-queries";
import { liveHref } from "@/lib/live";
import { useTheme } from "@/lib/theme";

const ICON: Partial<Record<InboxItem["type"], keyof typeof Ionicons.glyphMap>> = {
  CLASS_REMINDER: "alarm",
  WAITLIST_PROMOTED: "checkmark-circle",
  MEMBERSHIP_EXPIRING: "hourglass",
  PAYMENT_DUE: "wallet",
  PAYMENT_OVERDUE: "wallet",
  ANNOUNCEMENT: "megaphone",
  CLASS_FULL: "people",
  LIVE_CLASS_STARTING: "videocam",
  LIVE_PT_STARTING: "videocam",
  DEVICE_OFFLINE: "finger-print",
  DEVICE_REVIEW: "finger-print",
  SHOP_ORDER_READY: "bag-check",
  SHOP_ORDER_CANCELLED: "bag-remove",
};

/** Your notifications in this gym. Tapping one marks it read and opens what it's about. */
export default function InboxScreen() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useInbox();
  const read = useReadNotification();
  const readAll = useReadAll();
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = q.data?.pages[0]?.unread ?? 0;
  const { mark } = useBrand();
  const t = useTheme();
  const card = useCardStyle();

  const open = (n: InboxItem) => {
    if (!n.readAt) read.mutate(n.id);
    // An online session about to start: its call.
    if (n.live) return void router.push(liveHref(n.live));
    // Only where this role has a screen (e.g. members have no Alerts tab).
    const route = targetRoute(n.target, gym?.role, gym, n.type);
    if (route) router.push(route);
  };

  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </View>
      </View>
    );
  }
  if (q.error && !q.data) return <FormError message={errorMessage(q.error)} />;

  return (
    <View className="flex-1 bg-page">
      <BandTail />
      <FlatList
        className="flex-1"
        contentContainerClassName="gap-2 p-4 pb-10"
        data={items}
        keyExtractor={(n) => n.id}
        onEndReachedThreshold={0.5}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
        refreshing={q.isRefetching && !q.isFetchingNextPage}
        onRefresh={() => q.refetch()}
        ListHeaderComponent={
          unread ? (
            <View className="mb-2 flex-row items-center justify-between">
              <Text className="text-base font-semibold text-muted">{unread === 1 ? "1 unread" : `${unread} unread`}</Text>
              <Button label="Mark all read" variant="soft" compact icon="checkmark-done-outline" onPress={() => readAll.mutate()} loading={readAll.isPending} />
            </View>
          ) : null
        }
        ListEmptyComponent={<EmptyState icon="notifications-outline" title="No notifications yet" description="Class reminders, waitlist news, payment reminders and gym announcements will appear here." />}
        ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={t.muted} className="py-4" /> : null}
        renderItem={({ item: n }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${n.readAt ? "" : "Unread. "}${n.title}. ${n.body}. ${dateTime(n.createdAt, tz)}`}
            onPress={() => open(n)}
            style={card}
            className="flex-row gap-3 rounded-[22px] bg-card p-3.5 active:opacity-80"
          >
            <IconSquare icon={ICON[n.type] ?? "notifications"} size={40} />
            <View className="flex-1 gap-0.5">
              <View className="flex-row items-center gap-2">
                {!n.readAt ? <View accessibilityElementsHidden style={{ backgroundColor: mark }} className="size-2 rounded-full" /> : null}
                <Text className={`flex-1 text-base text-ink ${n.readAt ? "font-medium" : "font-bold"}`}>{n.title}</Text>
              </View>
              <Text className="text-sm text-muted">{n.body}</Text>
              <Text className="text-xs text-muted">{dateTime(n.createdAt, tz)}</Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}
