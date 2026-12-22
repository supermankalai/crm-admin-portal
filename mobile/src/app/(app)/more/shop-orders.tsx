import { useState } from "react";
import { FlatList, Modal, Pressable, RefreshControl, Text, View } from "react-native";
import { OrderStatusChip } from "@/components/shop/shop-ui";
import { Button, ChipGroup, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime, money } from "@/lib/format";
import { type ShopOrderTab, type StaffShopOrder, useShopOrderAction, useStaffShopOrders } from "@/lib/staff-queries";

const TABS: { value: ShopOrderTab; label: string }[] = [
  { value: "PLACED", label: "Placed" },
  { value: "READY", label: "Ready" },
  { value: "COLLECTED", label: "Done" },
];
const METHODS = [
  { value: "CASH", label: "Cash" },
  { value: "TRANSFER", label: "UPI / bank transfer" },
  { value: "CARD", label: "Card" },
] as const;
type Method = (typeof METHODS)[number]["value"];

/** Front desk: shop orders to pack, hand over and take payment for. */
export default function ShopOrdersScreen() {
  const tz = useSession().gym?.timezone ?? "UTC";
  const writable = useSession().gym?.access.writable ?? false;
  const [tab, setTab] = useState<ShopOrderTab>("PLACED");
  const [search, setSearch] = useState("");
  const q = useStaffShopOrders(tab, search);
  const action = useShopOrderAction();
  const [collecting, setCollecting] = useState<StaffShopOrder | null>(null);
  const [cancelling, setCancelling] = useState<StaffShopOrder | null>(null);

  const counts = q.data?.counts;
  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <View className="gap-3 px-4 pt-4">
        <View accessibilityRole="tablist" className="flex-row rounded-xl bg-zinc-200 p-1 dark:bg-zinc-800">
          {TABS.map((t) => {
            const on = t.value === tab && !search.trim();
            const n = t.value === "COLLECTED" ? null : counts?.[t.value];
            return (
              <Pressable key={t.value} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }} onPress={() => { setSearch(""); setTab(t.value); }} className={`min-h-11 flex-1 items-center justify-center rounded-lg ${on ? "bg-white dark:bg-zinc-950" : ""}`}>
                <Text className={`text-base ${on ? "font-semibold text-zinc-900 dark:text-zinc-50" : "text-zinc-600 dark:text-zinc-400"}`}>{n ? `${t.label} (${n})` : t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <TextField label="Search" placeholder="Order number or member name" value={search} onChangeText={setSearch} autoCorrect={false} returnKeyType="search" />
      </View>

      {action.error ? (
        <View className="px-4 pt-3">
          <FormError message={errorMessage(action.error)} />
        </View>
      ) : null}

      {q.isPending ? (
        <View className="gap-3 p-4">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </View>
      ) : q.error ? (
        <View className="p-4">
          <FormError message={errorMessage(q.error)} />
        </View>
      ) : (
        <FlatList
          data={q.data.orders}
          keyExtractor={(o) => o.id}
          contentContainerClassName="gap-3 p-4 pb-10"
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
          ListEmptyComponent={<EmptyState icon="bag-handle-outline" title={search.trim() ? "No matching orders" : tab === "PLACED" ? "No new orders" : tab === "READY" ? "Nothing waiting to be collected" : "No collected orders yet"} />}
          renderItem={({ item: o }) => (
            <View accessibilityLabel={`Order #${o.number}`} className="gap-2 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">{`#${o.number} · ${o.member.name}`}</Text>
                <OrderStatusChip status={o.status} />
              </View>
              {o.items.map((i, n) => (
                <Text key={n} className="text-base text-zinc-700 dark:text-zinc-300">
                  {`${i.quantity} × ${i.name}${i.option ? ` (${i.option})` : ""}`}
                </Text>
              ))}
              {o.note ? <Text className="text-sm italic text-zinc-500 dark:text-zinc-400">{`“${o.note}”`}</Text> : null}
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`${dateTime(o.placedAt, tz)} · ${money(o.totalMinor, o.currency)}`}</Text>
              {o.status === "PLACED" || o.status === "READY" ? (
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    {o.status === "PLACED" ? (
                      <Button label={`Mark ready: order #${o.number}`} onPress={() => action.mutate({ kind: "ready", orderId: o.id })} disabled={!writable || action.isPending} />
                    ) : (
                      <Button label={`Collected: order #${o.number}`} onPress={() => setCollecting(o)} disabled={!writable} />
                    )}
                  </View>
                  <Button label={`Cancel: order #${o.number}`} variant="ghost" onPress={() => setCancelling(o)} disabled={!writable} />
                </View>
              ) : null}
            </View>
          )}
        />
      )}

      <CollectSheet
        order={collecting}
        busy={action.isPending}
        onClose={() => setCollecting(null)}
        onConfirm={(method, reference) =>
          collecting && action.mutate({ kind: "collect", orderId: collecting.id, body: reference ? { method, reference } : { method } }, { onSuccess: () => setCollecting(null) })
        }
      />
      <CancelSheet
        order={cancelling}
        busy={action.isPending}
        onClose={() => setCancelling(null)}
        onConfirm={(reason) => cancelling && action.mutate({ kind: "cancel", orderId: cancelling.id, body: reason ? { reason } : {} }, { onSuccess: () => setCancelling(null) })}
      />
    </View>
  );
}

function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-black/40" />
      <View className="gap-4 rounded-t-3xl bg-white p-5 pb-10 dark:bg-zinc-900">
        <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {title}
        </Text>
        {children}
      </View>
    </Modal>
  );
}

function CollectSheet({ order, busy, onClose, onConfirm }: { order: StaffShopOrder | null; busy: boolean; onClose: () => void; onConfirm: (method: Method, reference: string) => void }) {
  const [method, setMethod] = useState<Method>("CASH");
  const [reference, setReference] = useState("");
  return (
    <Sheet visible={!!order} onClose={onClose} title={order ? `Collect order #${order.number}` : ""}>
      {order ? <Text className="text-base text-zinc-700 dark:text-zinc-300">{`Take ${money(order.totalMinor, order.currency)} from ${order.member.name}.`}</Text> : null}
      <ChipGroup label="Paid by" options={METHODS} value={method} onChange={setMethod} />
      <TextField label="Reference (optional)" value={reference} onChangeText={setReference} maxLength={100} autoCorrect={false} />
      <Button label="Mark collected" loading={busy} onPress={() => onConfirm(method, reference.trim())} />
      <Button label="Not now" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

function CancelSheet({ order, busy, onClose, onConfirm }: { order: StaffShopOrder | null; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Sheet visible={!!order} onClose={onClose} title={order ? `Cancel order #${order.number}?` : ""}>
      <TextField label="Reason for the member (optional)" value={reason} onChangeText={setReason} maxLength={200} placeholder="e.g. Out of stock, sorry!" />
      <Button label="Cancel order" variant="danger" loading={busy} onPress={() => onConfirm(reason.trim())} />
      <Button label="Keep order" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}
