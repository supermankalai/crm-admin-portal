import { Alert, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams } from "expo-router";
import { BandTail, OVERLAP } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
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
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <BandTail overlap />
      <View className="gap-4 px-4" style={{ marginTop: -OVERLAP }}>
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
            <Card lifted className="flex-row items-start gap-3">
              <IconSquare icon="bag-handle" topic="shop" size={44} />
              <View className="flex-1 gap-1">
                <View className="flex-row items-start justify-between gap-2">
                  <Text accessibilityRole="header" className="text-xl font-bold text-zinc-900">
                    {`Order #${o.number}`}
                  </Text>
                  <OrderStatusChip status={o.status} />
                </View>
                <Text className="text-sm text-zinc-500">{`Placed ${dateTime(o.placedAt, tz)}`}</Text>
              </View>
            </Card>

            {o.status === "CANCELLED" ? (
              <Banner tone="warning" icon="close-circle-outline">
                {o.cancelledBy === "MEMBER" ? "You cancelled this order." : `The gym cancelled this order${o.cancelReason ? `: ${o.cancelReason}` : "."}`}
              </Banner>
            ) : (
              <Card className="gap-3">
                <SectionHeading icon="navigate" topic="checkins" title="Where it is" />
                <StatusTracker status={o.status} />
                {o.status === "READY" ? <Text className="mt-3 text-base text-zinc-700">Show this order at the front desk and pay there: cash, UPI or card.</Text> : null}
                {o.status === "PLACED" ? <Text className="mt-3 text-base text-zinc-700">{"The gym will let you know when it's ready to collect."}</Text> : null}
              </Card>
            )}

            <Card className="gap-2">
              <SectionHeading icon="list" topic="shop" title="Items" />
              {o.items.map((i, n) => (
                <View key={n} className="flex-row justify-between gap-3">
                  <View className="flex-1">
                    <Text className="text-base text-zinc-900">
                      {`${i.quantity} × ${i.name}`}
                    </Text>
                    {i.option ? <Text className="text-sm text-zinc-500">{i.option}</Text> : null}
                  </View>
                  <Text className="text-base tabular-nums text-zinc-900">{money(i.lineTotalMinor, o.currency)}</Text>
                </View>
              ))}
              <View className="mt-1 flex-row items-center justify-between rounded-xl bg-emerald-100 px-3 py-2.5">
                <Text className="text-base font-bold text-emerald-900">Total</Text>
                <Text className="text-lg font-bold tabular-nums text-emerald-900">{money(o.totalMinor, o.currency)}</Text>
              </View>
              {o.note ? <Text className="text-sm text-zinc-500">{`Your note: ${o.note}`}</Text> : null}
            </Card>

            {cancel.error ? <FormError message={errorMessage(cancel.error)} /> : null}
            {o.status === "PLACED" ? <Button label="Cancel order" variant="danger" loading={cancel.isPending} onPress={confirmCancel} /> : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}
