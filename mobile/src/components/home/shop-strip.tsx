import { Pressable, ScrollView, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ProductPhoto, type ShopProduct } from "@/components/shop/shop-ui";
import { Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useCart } from "@/lib/cart";
import { money } from "@/lib/format";
import { useShopCatalog } from "@/lib/member-queries";

const SHOWN = 10;

/**
 * The gym shop on Home: up to 10 products to add straight to the cart (a product with flavours or
 * sizes asks first), then a button to the full shop. Hidden while the shop has nothing on show.
 */
export function ShopStrip({ onChoose, onOpenShop }: { onChoose: (product: ShopProduct) => void; onOpenShop: () => void }) {
  const { brand, onBrand } = useBrand();
  const catalog = useShopCatalog();
  const cart = useCart();

  if (catalog.isPending) return <Skeleton className="h-56 w-full rounded-2xl" />;
  const products = catalog.data?.products ?? [];
  if (!catalog.data || products.length === 0) return null;

  const add = (p: ShopProduct) => (p.options.length ? onChoose(p) : cart.add(p.id, null));

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900">
          From the gym shop
        </Text>
        <Text className="text-sm text-zinc-500">Pay at the desk</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 pr-1">
        {products.slice(0, SHOWN).map((p) => (
          <View key={p.id} className={`w-36 gap-1.5 rounded-2xl border border-zinc-200 bg-white p-2.5 ${p.inStock ? "" : "opacity-60"}`}>
            <ProductPhoto product={p} />
            <Text numberOfLines={2} className="min-h-10 text-sm font-semibold text-zinc-900">
              {p.name}
            </Text>
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-medium text-zinc-700">{money(p.priceMinor, p.currency)}</Text>
              {p.inStock ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Add ${p.name}`} onPress={() => add(p)} hitSlop={6} style={{ backgroundColor: brand }} className="h-9 w-9 items-center justify-center rounded-full">
                  <Ionicons name="add" size={20} color={onBrand} />
                </Pressable>
              ) : (
                <Text className="text-xs font-medium text-zinc-500">Out of stock</Text>
              )}
            </View>
          </View>
        ))}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel="Gym shop" onPress={onOpenShop} className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4">
        <Ionicons name="bag-handle-outline" size={18} color={brand} />
        <Text className="text-base font-semibold text-zinc-900">Gym shop</Text>
        <Ionicons name="chevron-forward" size={16} color="#a1a1aa" />
      </Pressable>
    </View>
  );
}
