import { Alert, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { OrderStatusChip, StatusTracker } from "@/components/shop/shop-ui";
import { Banner, Button, Card, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime, money } from "@/lib/format";
import { useCancelShopOrder, useShopOrder } from "@/lib/member-queries";

/** One shop order: where it is, what's in it, and Cancel while the gym hasn't packed it yet. */
export default function ShopOrderScreen() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const tz = useSession().gym?.timezone ?? "UTC";
  const q = useShopOrder(orderId);
  const cancel = useCancelShopOrder();
  const o = q.data;

  const confirmCancel = () =>
    Alert.alert("Cancel this order?", "The gym won't keep these items for you.", [
      { text: "Keep order", style: "cancel" },
      { text: "Cancel order", style: "destructive", onPress: () => cancel.mutate(orderId) },
    ]);

  return (
    <ScrollView className="flex-1 bg-zinc-50 dark:bg-zinc-950" contentContainerClassName="gap-4 p-4 pb-10">
      {q.isPending ? (
        <Card className="gap-2">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton />
          <Skeleton />
        </Card>
      ) : q.error || !o ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          <Card className="gap-1">
            <View className="flex-row items-start justify-between">
              <Text accessibilityRole="header" className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
                {`Order #${o.number}`}
              </Text>
              <OrderStatusChip status={o.status} />
            </View>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`Placed ${dateTime(o.placedAt, tz)}`}</Text>
          </Card>

          {o.status === "CANCELLED" ? (
            <Banner tone="warning" icon="close-circle-outline">
              {o.cancelledBy === "MEMBER" ? "You cancelled this order." : `The gym cancelled this order${o.cancelReason ? `: ${o.cancelReason}` : "."}`}
            </Banner>
          ) : (
            <Card>
              <StatusTracker status={o.status} />
              {o.status === "READY" ? <Text className="mt-3 text-base text-zinc-700 dark:text-zinc-300">Show this order at the front desk and pay there: cash, UPI or card.</Text> : null}
              {o.status === "PLACED" ? <Text className="mt-3 text-base text-zinc-700 dark:text-zinc-300">{"The gym will let you know when it's ready to collect."}</Text> : null}
            </Card>
          )}

          <Card className="gap-2">
            {o.items.map((i, n) => (
              <View key={n} className="flex-row justify-between gap-3">
                <View className="flex-1">
                  <Text className="text-base text-zinc-900 dark:text-zinc-50">
                    {`${i.quantity} × ${i.name}`}
                  </Text>
                  {i.option ? <Text className="text-sm text-zinc-500 dark:text-zinc-400">{i.option}</Text> : null}
                </View>
                <Text className="text-base tabular-nums text-zinc-900 dark:text-zinc-50">{money(i.lineTotalMinor, o.currency)}</Text>
              </View>
            ))}
            <View className="mt-1 flex-row justify-between border-t border-zinc-200 pt-2 dark:border-zinc-800">
              <Text className="text-base font-semibold text-zinc-900 dark:text-zinc-50">Total</Text>
              <Text className="text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{money(o.totalMinor, o.currency)}</Text>
            </View>
            {o.note ? <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`Your note: ${o.note}`}</Text> : null}
          </Card>

          {cancel.error ? <FormError message={errorMessage(cancel.error)} /> : null}
          {o.status === "PLACED" ? <Button label="Cancel order" variant="secondary" loading={cancel.isPending} onPress={confirmCancel} /> : null}
        </>
      )}
    </ScrollView>
  );
}
