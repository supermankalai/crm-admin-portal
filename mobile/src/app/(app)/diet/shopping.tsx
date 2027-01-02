import { useState } from "react";
import { Pressable, ScrollView, Share, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { FoodPhoto } from "@/components/diet/diet-ui";
import { Text } from "@/components/text";
import { Button, Card, ChipGroup, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { shoppingText } from "@/lib/diet";
import { useShoppingList } from "@/lib/diet-queries";
import { errorMessage } from "@/lib/errors";
import { useTheme } from "@/lib/theme";

/**
 * What to buy for the next 3 or 7 days of the plan, grouped like the food library. Ticks are only
 * on this phone (to tick off while shopping); Send shares what's left as text (WhatsApp or any app).
 */
export default function ShoppingScreen() {
  const [days, setDays] = useState<3 | 7>(7);
  const q = useShoppingList(days);
  const t = useTheme();
  const { fill, onFill } = useBrand();
  const [got, setGot] = useState<Set<string>>(new Set());
  const rows = q.data?.groups.flatMap((g) => g.rows) ?? [];
  const left = rows.filter((r) => !got.has(r.food.id)).length;
  const toggle = (id: string) =>
    setGot((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10">
      <ChipGroup<"3" | "7">
        label="For the next"
        options={[
          { value: "3", label: "3 days" },
          { value: "7", label: "7 days" },
        ]}
        value={String(days) as "3" | "7"}
        onChange={(v) => setDays(v === "3" ? 3 : 7)}
      />
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-[22px]" />
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : !q.data?.plan || rows.length === 0 ? (
        <EmptyState icon="cart-outline" title="Nothing to buy" description="Your diet plan has no foods yet." />
      ) : (
        <>
          <Text className="text-base text-muted" accessibilityLiveRegion="polite">
            {left} of {rows.length} left to buy
          </Text>
          {q.data.groups.map((g) => (
            <Card key={g.category} className="gap-1">
              <Text accessibilityRole="header" className="mb-1 text-[15px] font-bold text-ink">
                {g.label}
              </Text>
              {g.rows.map((r) => {
                const on = got.has(r.food.id);
                return (
                  <Pressable key={r.food.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${r.food.name}, ${r.label}`} onPress={() => toggle(r.food.id)} className="min-h-11 flex-row items-center gap-3 py-1.5">
                    <FoodPhoto url={r.food.photoUrl} size={40} />
                    <View className="flex-1">
                      <Text className={`text-base font-medium ${on ? "text-muted line-through" : "text-ink"}`}>{r.food.name}</Text>
                      <Text className="text-sm text-muted">{r.label}</Text>
                    </View>
                    <View className={`h-7 w-7 items-center justify-center rounded-full ${on ? "" : "border-2 border-line"}`} style={on ? { backgroundColor: fill } : undefined}>
                      {on ? <Ionicons name="checkmark" size={18} color={onFill} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          ))}
          <Button label="Send list" icon="share-outline" onPress={() => void Share.share({ message: shoppingText(q.data!, got) })} disabled={left === 0} />
          <Text className="text-center text-sm" style={{ color: t.muted }}>
            Amounts are portions from your plan.
          </Text>
        </>
      )}
    </ScrollView>
  );
}
