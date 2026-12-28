import { Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SHOP_STATUS_LABELS, type ShopOrderStatus } from "@fitcrm/shared/domain/shop";
import { StatusChip } from "@/components/status-chip";
import { Button, LIFT } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { absoluteUrl } from "@/lib/config";
import { money } from "@/lib/format";
import { withAlpha } from "@/lib/palette";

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
  const { brand, brandText } = useBrand();
  const box = size === "card" ? { width: "100%" as const, aspectRatio: 1 } : { width: 48, height: 48 };
  if (product.photoUrl) {
    return <Image source={{ uri: absoluteUrl(product.photoUrl)! }} style={[box, { borderRadius: 12 }]} contentFit="cover" cachePolicy="memory" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[box, { borderRadius: 12, backgroundColor: withAlpha(brand, 0.14) }]} className="items-center justify-center">
      <Text style={{ color: brandText }} className={size === "card" ? "text-2xl font-bold" : "text-base font-bold"}>
        {initials(product.name)}
      </Text>
    </View>
  );
}

export function QtyStepper({ name, quantity, onChange, max = 20 }: { name: string; quantity: number; onChange: (q: number) => void; max?: number }) {
  return (
    <View className="flex-row items-center gap-1" accessibilityLabel={`${name}, quantity ${quantity}`}>
      <Pressable accessibilityRole="button" accessibilityLabel={`One less ${name}`} onPress={() => onChange(quantity - 1)} className="h-11 w-11 items-center justify-center rounded-full bg-zinc-100">
        <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={18} color="#3f3f46" />
      </Pressable>
      <Text className="min-w-8 text-center text-base font-bold text-zinc-900">{quantity}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`One more ${name}`}
        accessibilityState={{ disabled: quantity >= max }}
        disabled={quantity >= max}
        onPress={() => onChange(quantity + 1)}
        className={`h-11 w-11 items-center justify-center rounded-full bg-zinc-100 ${quantity >= max ? "opacity-40" : ""}`}
      >
        <Ionicons name="add" size={18} color="#3f3f46" />
      </Pressable>
    </View>
  );
}

export function ProductCard({ product, inCart, onAdd, onQty }: { product: ShopProduct; inCart: number; onAdd: () => void; onQty: (q: number) => void }) {
  const out = !product.inStock;
  const { brand, brandText } = useBrand();
  return (
    <View style={LIFT} className={`w-[48%] gap-2 rounded-[20px] bg-white p-3 ${out ? "opacity-60" : ""}`}>
      <ProductPhoto product={product} />
      <Text numberOfLines={2} className="text-base font-semibold text-zinc-900">
        {product.name}
      </Text>
      <Text className="text-base font-bold text-zinc-900">{money(product.priceMinor, product.currency)}</Text>
      {out ? (
        <StatusChip label="Out of stock" tone="zinc" />
      ) : inCart > 0 && product.options.length === 0 ? (
        <QtyStepper name={product.name} quantity={inCart} onChange={onQty} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`Add ${product.name}`} onPress={onAdd} style={{ backgroundColor: withAlpha(brand, 0.12) }} className="min-h-11 flex-row items-center justify-center gap-1 rounded-xl">
          <Ionicons name="add" size={18} color={brandText} />
          <Text style={{ color: brandText }} className="text-base font-bold">{inCart > 0 ? `Add (${inCart} in cart)` : "Add"}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function OptionSheet({ product, onPick, onClose }: { product: ShopProduct | null; onPick: (option: string) => void; onClose: () => void }) {
  return (
    <Modal visible={!!product} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-zinc-900/55" />
      <View className="gap-3 rounded-t-[28px] bg-white p-5 pb-10">
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="-mt-2 mb-1 h-1 w-10 self-center rounded-full bg-zinc-300" />
        <Text accessibilityRole="header" className="text-[21px] font-bold text-zinc-900">
          Choose a flavour or size
        </Text>
        <Text className="text-base text-zinc-600">{product?.name}</Text>
        <View className="flex-row flex-wrap gap-2">
          {product?.options.map((o) => (
            <Pressable key={o} accessibilityRole="button" accessibilityLabel={o} onPress={() => onPick(o)} className="min-h-11 justify-center rounded-full border border-zinc-200 bg-zinc-100 px-4">
              <Text className="text-base font-medium text-zinc-900">{o}</Text>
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
  const { brand, onBrand } = useBrand();
  const at = STEPS.indexOf(status);
  return (
    <View accessibilityLabel={`Status: ${SHOP_STATUS_LABELS[status]}`} className="gap-3">
      {STEPS.map((s, i) => {
        const done = i <= at;
        return (
          <View key={s} className="flex-row items-center gap-3">
            <View style={{ backgroundColor: done ? brand : undefined }} className={`h-7 w-7 items-center justify-center rounded-full ${done ? "" : "border-2 border-zinc-300"}`}>
              {done ? <Ionicons name="checkmark" size={16} color={onBrand} /> : null}
            </View>
            <Text className={`text-base ${done ? "font-semibold text-zinc-900" : "text-zinc-500"}`}>{SHOP_STATUS_LABELS[s]}</Text>
          </View>
        );
      })}
    </View>
  );
}
