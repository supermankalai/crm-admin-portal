import { Modal, Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SHOP_STATUS_LABELS, type ShopOrderStatus } from "@fitcrm/shared/domain/shop";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";
import { money } from "@/lib/format";

/** Gym shop building blocks: product card, − / + stepper, option sheet, status chip and tracker. */

export type ShopProduct = { id: string; name: string; priceMinor: number; currency: string; options: string[]; inStock: boolean; photoUrl: string | null; description: string | null };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export function ProductPhoto({ product, size = "card" }: { product: Pick<ShopProduct, "name" | "photoUrl">; size?: "card" | "small" }) {
  const { brand } = useBrand();
  const box = size === "card" ? { width: "100%" as const, aspectRatio: 1 } : { width: 48, height: 48 };
  if (product.photoUrl) {
    return <Image source={{ uri: absoluteUrl(product.photoUrl)! }} style={[box, { borderRadius: 12 }]} contentFit="cover" cachePolicy="memory" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[box, { borderRadius: 12, backgroundColor: `${brand}22` }]} className="items-center justify-center">
      <Text style={{ color: brand }} className={size === "card" ? "text-2xl font-bold" : "text-base font-bold"}>
        {initials(product.name)}
      </Text>
    </View>
  );
}

export function QtyStepper({ name, quantity, onChange, max = 20 }: { name: string; quantity: number; onChange: (q: number) => void; max?: number }) {
  return (
    <View className="flex-row items-center gap-1" accessibilityLabel={`${name}, quantity ${quantity}`}>
      <Pressable accessibilityRole="button" accessibilityLabel={`One less ${name}`} onPress={() => onChange(quantity - 1)} className="h-11 w-11 items-center justify-center rounded-full border border-zinc-300 dark:border-zinc-700">
        <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={18} color="#71717a" />
      </Pressable>
      <Text className="min-w-8 text-center text-base font-semibold text-zinc-900 dark:text-zinc-50">{quantity}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`One more ${name}`}
        accessibilityState={{ disabled: quantity >= max }}
        disabled={quantity >= max}
        onPress={() => onChange(quantity + 1)}
        className={`h-11 w-11 items-center justify-center rounded-full border border-zinc-300 dark:border-zinc-700 ${quantity >= max ? "opacity-40" : ""}`}
      >
        <Ionicons name="add" size={18} color="#71717a" />
      </Pressable>
    </View>
  );
}

export function ProductCard({ product, inCart, onAdd, onQty }: { product: ShopProduct; inCart: number; onAdd: () => void; onQty: (q: number) => void }) {
  const out = !product.inStock;
  return (
    <View className={`w-[48%] gap-2 rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900 ${out ? "opacity-60" : ""}`}>
      <ProductPhoto product={product} />
      <Text numberOfLines={2} className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
        {product.name}
      </Text>
      <Text className="text-base text-zinc-700 dark:text-zinc-300">{money(product.priceMinor, product.currency)}</Text>
      {out ? (
        <StatusChip label="Out of stock" tone="zinc" />
      ) : inCart > 0 && product.options.length === 0 ? (
        <QtyStepper name={product.name} quantity={inCart} onChange={onQty} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`Add ${product.name}`} onPress={onAdd} className="min-h-11 flex-row items-center justify-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700">
          <Ionicons name="add" size={18} color="#71717a" />
          <Text className="text-base font-medium text-zinc-900 dark:text-zinc-50">{inCart > 0 ? `Add (${inCart} in cart)` : "Add"}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function OptionSheet({ product, onPick, onClose }: { product: ShopProduct | null; onPick: (option: string) => void; onClose: () => void }) {
  return (
    <Modal visible={!!product} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-black/40" />
      <View className="gap-3 rounded-t-3xl bg-white p-5 pb-10 dark:bg-zinc-900">
        <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          Choose a flavour or size
        </Text>
        <Text className="text-base text-zinc-600 dark:text-zinc-400">{product?.name}</Text>
        <View className="flex-row flex-wrap gap-2">
          {product?.options.map((o) => (
            <Pressable key={o} accessibilityRole="button" accessibilityLabel={o} onPress={() => onPick(o)} className="min-h-11 justify-center rounded-full border border-zinc-300 px-4 dark:border-zinc-700">
              <Text className="text-base text-zinc-900 dark:text-zinc-50">{o}</Text>
            </Pressable>
          ))}
        </View>
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

const STATUS_TONE: Record<ShopOrderStatus, "sky" | "amber" | "green" | "zinc"> = { PLACED: "sky", READY: "amber", COLLECTED: "green", CANCELLED: "zinc" };

export function OrderStatusChip({ status }: { status: ShopOrderStatus }) {
  return <StatusChip label={SHOP_STATUS_LABELS[status]} tone={STATUS_TONE[status]} />;
}

const STEPS: ShopOrderStatus[] = ["PLACED", "READY", "COLLECTED"];

/** Placed → Ready → Collected, with words (not colour alone) for where the order is. */
export function StatusTracker({ status }: { status: ShopOrderStatus }) {
  const { brand } = useBrand();
  const at = STEPS.indexOf(status);
  return (
    <View accessibilityLabel={`Status: ${SHOP_STATUS_LABELS[status]}`} className="gap-3">
      {STEPS.map((s, i) => {
        const done = i <= at;
        return (
          <View key={s} className="flex-row items-center gap-3">
            <View style={{ backgroundColor: done ? brand : undefined }} className={`h-7 w-7 items-center justify-center rounded-full ${done ? "" : "border-2 border-zinc-300 dark:border-zinc-700"}`}>
              {done ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
            </View>
            <Text className={`text-base ${done ? "font-semibold text-zinc-900 dark:text-zinc-50" : "text-zinc-500"}`}>{SHOP_STATUS_LABELS[s]}</Text>
          </View>
        );
      })}
    </View>
  );
}
