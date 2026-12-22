import { FlatList, Pressable, RefreshControl, Switch, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { ProductPhoto } from "@/components/shop/shop-ui";
import { Button, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { money } from "@/lib/format";
import { useProductFlags, useStaffShopProducts } from "@/lib/staff-queries";

/** Owner / manager: the gym's products, with quick In stock and Visible switches. */
export default function ShopProductsScreen() {
  const router = useRouter();
  const writable = useSession().gym?.access.writable ?? false;
  const q = useStaffShopProducts();
  const flags = useProductFlags();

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
      data={q.data.products}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      ListHeaderComponent={
        <View className="gap-3">
          <Button label="Add product" icon="add" onPress={() => router.push("/more/shop-products/edit")} disabled={!writable} />
          {flags.error ? <FormError message={errorMessage(flags.error)} /> : null}
        </View>
      }
      ListEmptyComponent={<EmptyState icon="bag-handle-outline" title="No products yet" description="Add what you sell at the desk: supplements, drinks, apparel." />}
      renderItem={({ item: p }) => (
        <View className="gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${p.name}`} onPress={() => router.push({ pathname: "/more/shop-products/edit", params: { productId: p.id } })} className="flex-row items-center gap-3">
            <ProductPhoto product={p} size="small" />
            <View className="flex-1">
              <Text className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{p.name}</Text>
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`${money(p.priceMinor, p.currency)}${p.options.length ? ` · ${p.options.length} options` : ""}`}</Text>
            </View>
          </Pressable>
          <View className="flex-row items-center justify-between">
            <Text className="text-base text-zinc-700 dark:text-zinc-300">In stock</Text>
            <Switch accessibilityLabel={`In stock: ${p.name}`} value={p.inStock} disabled={!writable} onValueChange={(v) => flags.mutate({ productId: p.id, inStock: v })} />
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-base text-zinc-700 dark:text-zinc-300">Visible to members</Text>
            <Switch accessibilityLabel={`Visible: ${p.name}`} value={p.isVisible} disabled={!writable} onValueChange={(v) => flags.mutate({ productId: p.id, isVisible: v })} />
          </View>
        </View>
      )}
    />
  );
}
