import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { OrderStatusChip } from "@/components/shop/shop-ui";
import { Button, EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime, money } from "@/lib/format";
import { useShopOrders } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

/** Your shop orders, newest first. */
export default function MyOrdersScreen() {
  const router = useRouter();
  const tz = useSession().gym?.timezone ?? "UTC";
  const q = useShopOrders();
  const t = useTheme();
  const card = useCardStyle();

  if (q.isPending) {
    return (
      <View className="flex-1 gap-3 bg-subtle p-4">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </View>
    );
  }
  if (q.error) {
    return (
      <View className="flex-1 bg-subtle p-4">
        <FormError message={errorMessage(q.error)} />
      </View>
    );
  }
  return (
    <View className="flex-1 bg-page">
      <BandTail />
      <FlatList
        className="flex-1"
        contentContainerClassName="gap-3 p-4 pb-10"
        data={q.data.orders}
        keyExtractor={(o) => o.id}
        refreshControl={<RefreshControl tintColor={t.muted} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        ListEmptyComponent={<EmptyState icon="bag-handle-outline" title="No orders yet" description="Orders you place in the gym shop show up here." action={<Button label="Go to the shop" variant="secondary" onPress={() => router.push("/more/shop")} />} />}
        renderItem={({ item: o }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Order #${o.number}`}
            onPress={() => router.push(`/more/shop/orders/${o.id}`)}
            style={card}
            className="flex-row items-center gap-3 rounded-[20px] bg-card p-4 active:bg-subtle"
          >
            <IconSquare icon="bag-handle-outline" size={40} />
            <View className="flex-1 gap-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-base font-bold text-ink">{`Order #${o.number}`}</Text>
                <OrderStatusChip status={o.status} />
              </View>
              <Text numberOfLines={1} className="text-base text-muted">
                {o.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)).join(", ")}
              </Text>
              <Text className="text-sm text-muted">
                {`${dateTime(o.placedAt, tz)} · ${money(o.totalMinor, o.currency)}`}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={t.muted} />
          </Pressable>
        )}
      />
    </View>
  );
}
