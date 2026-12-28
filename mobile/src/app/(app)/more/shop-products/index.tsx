import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ProductPhoto } from "@/components/shop/shop-ui";
import { BandAction, BandTail } from "@/components/band-header";
import { BrandSwitch, EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { wholeMoney } from "@/lib/format";
import { useProductFlags, useStaffShopProducts } from "@/lib/staff-queries";
import { useTheme } from "@/lib/theme";

/** Owner / manager: the gym's products, with quick In stock and Visible switches. */
export default function ShopProductsScreen() {
  const router = useRouter();
  const writable = useSession().gym?.access.writable ?? false;
  const q = useStaffShopProducts();
  const flags = useProductFlags();
  const t = useTheme();
  const card = useCardStyle();

  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          <Skeleton className="h-32 w-full rounded-[18px]" />
          <Skeleton className="h-32 w-full rounded-[18px]" />
        </View>
      </View>
    );
  }
  if (q.error) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="p-4">
          <FormError message={errorMessage(q.error)} />
        </View>
      </View>
    );
  }
  return (
    <FlatList
      className="flex-1 bg-page"
      contentContainerClassName="gap-3 pb-10"
      data={q.data.products}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      ListHeaderComponent={
        <View className="gap-3 pb-1">
          <BandTail>
            <BandAction label="Add product" icon="add" onPress={() => router.push("/more/shop-products/edit")} disabled={!writable} />
          </BandTail>
          {flags.error ? (
            <View className="px-4">
              <FormError message={errorMessage(flags.error)} />
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={<EmptyState icon="bag-handle-outline" title="No products yet" description="Add what you sell at the desk: supplements, drinks, apparel." />}
      renderItem={({ item: p }) => (
        <View style={card} className="mx-4 gap-3 rounded-[22px] bg-card p-3.5">
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${p.name}`} onPress={() => router.push({ pathname: "/more/shop-products/edit", params: { productId: p.id } })} className="flex-row items-center gap-3">
            <ProductPhoto product={p} size="small" />
            <View className="flex-1">
              <Text className="text-base font-bold text-ink">{p.name}</Text>
              <Text className="text-[13px] text-muted">{`${wholeMoney(p.priceMinor, p.currency)}${p.options.length ? ` · ${p.options.length} options` : ""}`}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={t.muted} />
          </Pressable>
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between rounded-xl bg-subtle py-1 pl-3 pr-1.5">
              <Text className="text-sm font-medium text-ink">In stock</Text>
              <BrandSwitch accessibilityLabel={`In stock: ${p.name}`} value={p.inStock} disabled={!writable} onValueChange={(v) => flags.mutate({ productId: p.id, inStock: v })} />
            </View>
            <View className="flex-row items-center justify-between rounded-xl bg-subtle py-1 pl-3 pr-1.5">
              <Text className="text-sm font-medium text-ink">Visible to members</Text>
              <BrandSwitch accessibilityLabel={`Visible: ${p.name}`} value={p.isVisible} disabled={!writable} onValueChange={(v) => flags.mutate({ productId: p.id, isVisible: v })} />
            </View>
          </View>
        </View>
      )}
    />
  );
}
