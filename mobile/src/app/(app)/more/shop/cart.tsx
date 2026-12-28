import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SHOP_LIMITS, SHOP_LINE_PROBLEM_TEXT } from "@fitcrm/shared/domain/shop";
import { BandTail } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { QtyStepper } from "@/components/shop/shop-ui";
import { Banner, Button, Card, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { useCart } from "@/lib/cart";
import { errorMessage } from "@/lib/errors";
import { money } from "@/lib/format";
import { useCartCheck, usePlaceShopOrder } from "@/lib/member-queries";

/** The cart, priced and checked by the server. Nothing is paid here: the member pays at the desk. */
export default function CartScreen() {
  const router = useRouter();
  const cart = useCart();
  const check = useCartCheck(cart.lines);
  const place = usePlaceShopOrder();
  const [note, setNote] = useState("");

  const info = (productId: string, option: string | null) => check.data?.lines.find((l) => l.productId === productId && l.option === option);
  const rows = cart.lines.map((l) => ({ line: l, info: info(l.productId, l.option) }));
  const blocked = rows.length === 0 || rows.some((r) => !r.info || r.info.problem !== null);
  const currency = useSession().gym?.currency ?? "INR";
  const total = rows.reduce((sum, r) => sum + (r.info && !r.info.problem ? (r.info.unitPriceMinor ?? 0) * r.line.quantity : 0), 0);

  if (cart.lines.length === 0) {
    return (
      <View className="flex-1 bg-zinc-100 p-4">
        <EmptyState icon="cart-outline" title="Your cart is empty" description="Add something from the gym shop." action={<Button label="Back to the shop" variant="secondary" onPress={() => router.back()} />} />
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-4 p-4">
        <Card className="gap-4">
          <SectionHeading icon="cart" topic="shop" title="In your cart" />
          {rows.map(({ line, info: i }) => {
            const name = i?.name ?? "Product";
            return (
              <View key={`${line.productId}:${line.option ?? ""}`} className="gap-2">
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1">
                    <Text className="text-base font-bold text-zinc-900">{i ? name : "Checking…"}</Text>
                    {line.option ? <Text className="text-sm text-zinc-500">{line.option}</Text> : null}
                    {i?.problem ? <Text className="text-sm font-medium text-red-600">{SHOP_LINE_PROBLEM_TEXT[i.problem]}</Text> : null}
                  </View>
                  {i && !i.problem ? <Text className="text-base font-semibold tabular-nums text-zinc-900">{money((i.unitPriceMinor ?? 0) * line.quantity, currency)}</Text> : null}
                </View>
                <View className="flex-row items-center justify-between">
                  {i?.problem ? <View /> : <QtyStepper name={name} quantity={line.quantity} max={SHOP_LIMITS.maxQty} onChange={(n) => cart.setQty(line.productId, line.option, n)} />}
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} onPress={() => cart.remove(line.productId, line.option)} className="min-h-11 flex-row items-center gap-1 px-2">
                    <Ionicons name="close" size={18} color="#71717a" />
                    <Text className="text-base text-zinc-600">Remove</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </Card>

        {check.error ? <FormError message={errorMessage(check.error)} /> : null}

        <View className="flex-row gap-3 rounded-[18px] bg-sky-100 p-4">
          <IconSquare icon="storefront" topic="checkins" />
          <View className="flex-1 gap-0.5">
            <Text className="text-base font-bold text-zinc-900">Collect at the front desk</Text>
            <Text className="text-base text-zinc-700">Pay when you collect: cash, UPI or card</Text>
            <Text className="text-sm text-zinc-600">{"We'll let you know when it's ready."}</Text>
          </View>
        </View>

        <TextField label="Note for the gym (optional)" value={note} onChangeText={setNote} maxLength={SHOP_LIMITS.maxNote} multiline placeholder="e.g. I'll pick it up after my evening session" />

        <View className="flex-row items-center justify-between rounded-[18px] bg-emerald-100 px-4 py-3.5">
          <Text className="text-lg font-bold text-emerald-900">Total</Text>
          {check.isPending ? <Skeleton className="h-6 w-24" /> : <Text className="text-[22px] font-bold tabular-nums text-emerald-900">{money(total, currency)}</Text>}
        </View>
        {blocked && rows.some((r) => r.info?.problem) ? <Banner tone="warning" icon="alert-circle-outline">Remove the items marked in red to place your order.</Banner> : null}
        {place.error ? <FormError message={errorMessage(place.error)} /> : null}
        <Button
          label="Place order"
          disabled={blocked}
          loading={place.isPending}
          onPress={() =>
            place.mutate(
              { lines: cart.lines, note: note.trim() },
              {
                onSuccess: (order) => {
                  cart.clear();
                  router.replace(`/more/shop/orders/${order.id}`);
                },
                onError: () => void check.refetch(),
              },
            )
          }
        />
      </View>
    </ScrollView>
  );
}
