import { qtyLabel, sumTotals } from "@fitcrm/shared/domain/diet";
import type { Tone } from "@/lib/tones";
import type { DietCheckRow, DietDay, DietMeal, ShoppingList } from "./diet-queries";

/**
 * Diet plan helpers for the phone: what a meal card says, how a day's numbers compare with the
 * plan, and the shopping list as text to send.
 */

export type MealState = "open" | "done" | "swapped" | "skipped";

export function mealState(meal: DietMeal): MealState {
  if (!meal.log) return "open";
  return meal.log.status === "AS_PLANNED" ? "done" : meal.log.status === "SWAPPED" ? "swapped" : "skipped";
}

export const MEAL_STATE_CHIP: Record<Exclude<MealState, "open">, { label: string; tone: Tone }> = {
  done: { label: "Eaten", tone: "green" },
  swapped: { label: "Swapped", tone: "sky" },
  skipped: { label: "Skipped", tone: "zinc" },
};

/** The foods to eat (not the swaps). */
export const mainItems = (meal: DietMeal) => meal.items.filter((i) => !i.isSwap);
export const swapItems = (meal: DietMeal) => meal.items.filter((i) => i.isSwap);

/** "Idli · Sambar · Filter coffee" */
export function foodsLine(meal: DietMeal): string {
  return mainItems(meal).map((i) => i.food.name).join(" · ");
}

/** "2 pieces (100 g)" or "1.5 × 1 cup". */
export const amount = (item: DietMeal["items"][number]) => qtyLabel(item.qtyTenths, item.food.portion);

/** Calories and protein of a meal as planned. */
export function mealTotals(meal: DietMeal) {
  return sumTotals(mainItems(meal).map((i) => ({ food: i.food, qtyTenths: i.qtyTenths })));
}

/** The photo for a meal card: the member's own photo if they took one, else the first food's. */
export function mealPhoto(meal: DietMeal): string | null {
  return meal.log?.photoUrl ?? mainItems(meal).find((i) => i.food.photoUrl)?.food.photoUrl ?? null;
}

/** Part of the ring to fill: 0–1, never past full (going over shows as text). */
export function ringFraction(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(1, value / target));
}

/** How many meals of the day are ticked (eaten, swapped or skipped all count as answered). */
export function ticked(day: Pick<DietDay, "meals">) {
  return { done: day.meals.filter((m) => m.log !== null).length, total: day.meals.length };
}

/** Followed % as a tone: under 50% needs a nudge, under 75% is okay, else doing well. */
export function followTone(pct: number | null): Tone {
  if (pct === null) return "zinc";
  return pct < 50 ? "red" : pct < 75 ? "amber" : "green";
}

/** Under this followed %, a client goes in the trainer's "Need a nudge" list. */
export const NUDGE_BELOW = 50;

/** The line under a client's name in Diet check. */
export function checkNote(row: DietCheckRow): string {
  if (row.pct === null) return "No meals due yet this week";
  if (!row.lastLoggedAt) return "Nothing ticked this week";
  if (row.followed === row.counted) return "Every meal followed";
  if (row.mostMissed) return `Misses ${row.mostMissed.name} most (${row.mostMissed.times}×)`;
  return `${row.followed} of ${row.counted} meals followed`;
}

/** The shopping list as plain text, for WhatsApp or any app the member shares it to. */
export function shoppingText(list: ShoppingList, gotIds: ReadonlySet<string> = new Set()): string {
  const lines = [`Shopping list: ${list.plan?.title ?? "my diet plan"} (next ${list.days} days)`];
  for (const g of list.groups) {
    const rows = g.rows.filter((r) => !gotIds.has(r.food.id));
    if (!rows.length) continue;
    lines.push("", g.label);
    for (const r of rows) lines.push(`- ${r.food.name}: ${r.label}`);
  }
  return lines.join("\n");
}
