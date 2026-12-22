import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SHOP_CATEGORIES, SHOP_CATEGORY_LABELS, type ShopCategory } from "@fitcrm/shared/domain/shop";
import { OptionSheet, ProductCard, type ShopProduct } from "@/components/shop/shop-ui";
import { ChipGroup, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useCart } from "@/lib/cart";
import { errorMessage } from "@/lib/errors";
import { useShopCatalog } from "@/lib/member-queries";

/** The gym's shop: browse, pick a flavour or size, add to the cart. Pay when you collect at the desk. */
export default function ShopScreen() {
  const router = useRouter();
  const { brand, onBrand } = useBrand();
  const q = useShopCatalog();
  const cart = useCart();
  const [category, setCategory] = useState<ShopCategory | undefined>(undefined);
  const [choosing, setChoosing] = useState<ShopProduct | null>(null);

  const products = useMemo(() => q.data?.products ?? [], [q.data]);
  const categories = useMemo(() => SHOP_CATEGORIES.filter((c) => products.some((p) => p.category === c)), [products]);
  const shown = category ? products.filter((p) => p.category === category) : products;
  const inCart = (id: string) => cart.lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0);

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentContainerClassName="gap-4 p-4 pb-28">
        {q.isPending ? (
          <View className="flex-row flex-wrap justify-between gap-y-3">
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
            <Text className="text-base text-zinc-600 dark:text-zinc-400">Order here, collect and pay at the front desk.</Text>
            {categories.length > 1 ? (
              <ChipGroup options={[{ value: undefined, label: "All" }, ...categories.map((c) => ({ value: c, label: SHOP_CATEGORY_LABELS[c] }))]} value={category} onChange={setCategory} />
            ) : null}
            <View className="flex-row flex-wrap justify-between gap-y-3">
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
      </ScrollView>

      {cart.count > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cart, ${cart.count} ${cart.count === 1 ? "item" : "items"}`}
          onPress={() => router.push("/more/shop/cart")}
          style={{ backgroundColor: brand }}
          className="absolute bottom-6 left-4 right-4 min-h-14 flex-row items-center justify-center gap-2 rounded-2xl px-4"
        >
          <Ionicons name="cart-outline" size={20} color={onBrand} />
          <Text style={{ color: onBrand }} className="text-base font-semibold">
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
