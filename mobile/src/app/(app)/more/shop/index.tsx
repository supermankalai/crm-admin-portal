import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SHOP_CATEGORIES, SHOP_CATEGORY_LABELS, type ShopCategory } from "@fitcrm/shared/domain/shop";
import { BandTail, BandText } from "@/components/band-header";
import { FilterChips } from "@/components/blocks";
import { OptionSheet, ProductCard, type ShopProduct } from "@/components/shop/shop-ui";
import { EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useCart } from "@/lib/cart";
import { errorMessage } from "@/lib/errors";
import { useShopCatalog } from "@/lib/member-queries";

/** More → Gym shop (a stack screen under the gym-coloured header). */
export default function ShopScreen() {
  return <ShopCatalog tail />;
}

/** The line on the band over the shop. */
export function ShopBandLine() {
  return (
    <BandText faint className="text-[15px]">
      Order here, collect and pay at the front desk.
    </BandText>
  );
}

/**
 * The gym's shop: browse, pick a flavour or size, add to the cart. Pay when you collect at the desk.
 * As a tab the band (and its line) comes from the tab's Screen; as a stack screen it draws the tail.
 */
export function ShopCatalog({ tail = false }: { tail?: boolean }) {
  const router = useRouter();
  const { fill, onFill } = useBrand();
  const q = useShopCatalog();
  const cart = useCart();
  const [category, setCategory] = useState<ShopCategory | undefined>(undefined);
  const [choosing, setChoosing] = useState<ShopProduct | null>(null);

  const products = useMemo(() => q.data?.products ?? [], [q.data]);
  const categories = useMemo(() => SHOP_CATEGORIES.filter((c) => products.some((p) => p.category === c)), [products]);
  const shown = category ? products.filter((p) => p.category === category) : products;
  const inCart = (id: string) => cart.lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0);

  return (
    <View className="flex-1 bg-page">
      <ScrollView contentContainerClassName="gap-4 pb-28">
        {tail ? (
          <BandTail>
            <ShopBandLine />
          </BandTail>
        ) : null}
        <View className="gap-4 px-4">
          {q.isPending ? (
            <View className="flex-row flex-wrap justify-between gap-y-3 pt-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-56 w-[48%] rounded-2xl" />
              ))}
            </View>
          ) : q.error ? (
            <FormError message={errorMessage(q.error)} />
          ) : products.length === 0 ? (
            <EmptyState icon="bag-handle-outline" title="Nothing in the shop yet" description="Your gym hasn't added any products. Check back soon." />
          ) : (
            <>
              {categories.length > 1 ? (
                <View className="-mx-4 pt-4">
                  <FilterChips label="Category" options={[{ value: undefined, label: "All" }, ...categories.map((c) => ({ value: c, label: SHOP_CATEGORY_LABELS[c] }))]} value={category} onChange={setCategory} />
                </View>
              ) : null}
              <View className={`flex-row flex-wrap justify-between gap-y-3 ${categories.length > 1 ? "" : "pt-4"}`}>
                {shown.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    inCart={inCart(p.id)}
                    onAdd={() => (p.options.length ? setChoosing(p) : cart.add(p.id, null))}
                    onQty={(n) => cart.setQty(p.id, null, n)}
                  />
                ))}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {cart.count > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cart, ${cart.count} ${cart.count === 1 ? "item" : "items"}`}
          onPress={() => router.push("/more/shop/cart")}
          // Floats over the list, so it carries its own shadow on both themes.
          style={{ backgroundColor: fill, boxShadow: "0 8px 24px rgba(0,0,0,0.28)" }}
          className="absolute bottom-6 left-4 right-4 min-h-14 flex-row items-center justify-center gap-2 rounded-full px-4"
        >
          <Ionicons name="cart" size={20} color={onFill} />
          <Text style={{ color: onFill }} className="text-base font-bold">
            {`View cart · ${cart.count} ${cart.count === 1 ? "item" : "items"}`}
          </Text>
        </Pressable>
      ) : null}

      <OptionSheet
        product={choosing}
        onClose={() => setChoosing(null)}
        onPick={(option) => {
          if (choosing) cart.add(choosing.id, option);
          setChoosing(null);
        }}
      />
    </View>
  );
}
