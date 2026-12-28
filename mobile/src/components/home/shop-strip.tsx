import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SectionHeading } from "@/components/blocks";
import { ProductPhoto, type ShopProduct } from "@/components/shop/shop-ui";
import { Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useCart } from "@/lib/cart";
import { money } from "@/lib/format";
import { TOPICS } from "@/lib/palette";
import { useShopCatalog } from "@/lib/member-queries";

const SHOWN = 10;

/**
 * The gym shop on Home: up to 10 products to add straight to the cart (a product with flavours or
 * sizes asks first), then a button to the full shop. Hidden while the shop has nothing on show.
 */
export function ShopStrip({ onChoose, onOpenShop }: { onChoose: (product: ShopProduct) => void; onOpenShop: () => void }) {
  const { brand, onBrand } = useBrand();
  const shop = TOPICS.shop;
  const catalog = useShopCatalog();
  const cart = useCart();

  if (catalog.isPending) return <Skeleton className="h-56 w-full rounded-2xl" />;
  const products = catalog.data?.products ?? [];
  if (!catalog.data || products.length === 0) return null;

  const add = (p: ShopProduct) => (p.options.length ? onChoose(p) : cart.add(p.id, null));

  return (
    <View className="gap-3">
      <SectionHeading icon="bag-handle" topic="shop" title="From the gym shop" right={<Text className="text-[13px] text-zinc-600">Pay at the desk</Text>} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4" contentContainerClassName="gap-3 px-4">
        {products.slice(0, SHOWN).map((p) => (
          <View key={p.id} className={`w-36 gap-1.5 rounded-2xl bg-white p-2.5 ${p.inStock ? "" : "opacity-60"}`}>
            <ProductPhoto product={p} />
            <Text numberOfLines={2} className="min-h-10 text-sm font-semibold text-zinc-900">
              {p.name}
            </Text>
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-bold text-zinc-900">{money(p.priceMinor, p.currency)}</Text>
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
      <Pressable accessibilityRole="button" accessibilityLabel="Gym shop" onPress={onOpenShop} style={{ backgroundColor: shop.tint }} className="min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] px-4 active:opacity-80">
        <Ionicons name="bag-handle" size={18} color={shop.solid} />
        <Text style={{ color: "#9d174d" }} className="text-base font-bold">
          Gym shop
        </Text>
        <Ionicons name="chevron-forward" size={16} color="#9d174d" />
      </Pressable>
    </View>
  );
}
