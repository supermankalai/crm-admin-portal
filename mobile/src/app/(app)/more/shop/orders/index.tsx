import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { OrderStatusChip } from "@/components/shop/shop-ui";
import { Button, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime, money } from "@/lib/format";
import { useShopOrders } from "@/lib/member-queries";

/** Your shop orders, newest first. */
export default function MyOrdersScreen() {
  const router = useRouter();
  const tz = useSession().gym?.timezone ?? "UTC";
  const q = useShopOrders();

  if (q.isPending) {
    return (
      <View className="flex-1 gap-3 bg-zinc-50 p-4 dark:bg-zinc-950">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </View>
    );
  }
  if (q.error) {
    return (
      <View className="flex-1 bg-zinc-50 p-4 dark:bg-zinc-950">
        <FormError message={errorMessage(q.error)} />
      </View>
    );
  }
  return (
    <FlatList
      className="flex-1 bg-zinc-50 dark:bg-zinc-950"
      contentContainerClassName="gap-3 p-4 pb-10"
      data={q.data.orders}
      keyExtractor={(o) => o.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      ListEmptyComponent={<EmptyState icon="bag-handle-outline" title="No orders yet" description="Orders you place in the gym shop show up here." action={<Button label="Go to the shop" variant="secondary" onPress={() => router.push("/more/shop")} />} />}
      renderItem={({ item: o }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Order #${o.number}`}
          onPress={() => router.push(`/more/shop/orders/${o.id}`)}
          className="gap-1 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{`Order #${o.number}`}</Text>
            <OrderStatusChip status={o.status} />
          </View>
          <Text numberOfLines={1} className="text-base text-zinc-600 dark:text-zinc-400">
            {o.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)).join(", ")}
          </Text>
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">
            {`${dateTime(o.placedAt, tz)} · ${money(o.totalMinor, o.currency)}`}
          </Text>
        </Pressable>
      )}
    />
  );
}
