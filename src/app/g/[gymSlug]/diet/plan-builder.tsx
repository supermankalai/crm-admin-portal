"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, Repeat, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  DAY_TYPE_LABELS,
  DIET_CATEGORIES,
  DIET_CATEGORY_LABELS,
  DIET_GOALS,
  DIET_GOAL_LABELS,
  DIET_LIMITS,
  FOOD_TYPES,
  PLAN_FOOD_TYPE_LABELS,
  fitsPlan,
  formatQty,
  grams,
  itemTotals,
  mealTimeInput,
  parseMealTime,
  proteinTip,
  sumTotals,
  targetState,
  targetText,
  type DayType,
  type DietCategory,
  type DietGoal,
  type FoodType,
  type Totals,
} from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { saveDietPlanAction } from "./actions";
import { FoodThumb, FoodTypeMark } from "./diet-shared";

export type BuilderFood = {
  id: string;
  name: string;
  category: DietCategory;
  foodType: FoodType;
  portion: string;
  kcal: number;
  proteinDg: number;
  carbsDg: number;
  fatDg: number;
  archived: boolean;
  photoSrc: string | null;
};

type Item = { foodId: string; qtyTenths: number; isSwap: boolean };
type Meal = { key: string; name: string; time: string; items: Item[] };
export type BuilderPlan = {
  title: string;
  goal: DietGoal;
  foodType: FoodType;
  kcalTarget: number;
  proteinTargetG: number;
  carbsTargetG: number;
  fatTargetG: number;
  hasRestDay: boolean;
  restKcalTarget: number | null;
  restCarbsTargetG: number | null;
  waterMl: number;
  notes: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  workoutMeals: { name: string; atMinute: number | null; items: Item[] }[];
  restMeals: { name: string; atMinute: number | null; items: Item[] }[];
};

let seq = 0;
const key = () => `m${++seq}`;
const toMeals = (meals: BuilderPlan["workoutMeals"]): Meal[] => meals.map((m) => ({ key: key(), name: m.name, time: mealTimeInput(m.atMinute), items: m.items }));

export const BLANK_DIET_PLAN: BuilderPlan = {
  title: "",
  goal: "FAT_LOSS",
  foodType: "VEG",
  kcalTarget: 1800,
  proteinTargetG: 100,
  carbsTargetG: 200,
  fatTargetG: 55,
  hasRestDay: false,
  restKcalTarget: null,
  restCarbsTargetG: null,
  waterMl: 3000,
  notes: "",
  status: "ACTIVE",
  workoutMeals: [
    { name: "Breakfast", atMinute: 480, items: [] },
    { name: "Lunch", atMinute: 780, items: [] },
    { name: "Evening snack", atMinute: 1020, items: [] },
    { name: "Dinner", atMinute: 1230, items: [] },
  ],
  restMeals: [],
};

const TONE = { on: "text-emerald-700 dark:text-emerald-400", short: "text-amber-700 dark:text-amber-400", over: "text-red-700 dark:text-red-400" } as const;

/** Build or edit a diet plan: meals per day with foods and swaps, live totals against the targets. */
export function PlanBuilder({
  gymSlug,
  foods,
  initial,
  planId,
  memberId = null,
  readOnly = false,
}: {
  gymSlug: string;
  foods: BuilderFood[];
  initial: BuilderPlan;
  planId?: string;
  memberId?: string | null;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [p, setP] = useState(() => ({ ...initial, workoutMeals: undefined, restMeals: undefined }));
  const [meals, setMeals] = useState<Record<DayType, Meal[]>>(() => ({ WORKOUT: toMeals(initial.workoutMeals), REST: toMeals(initial.restMeals) }));
  const [day, setDay] = useState<DayType>("WORKOUT");
  const [picker, setPicker] = useState<{ mealKey: string; isSwap: boolean } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const byId = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const set = <K extends keyof typeof p>(k: K, v: (typeof p)[K]) => setP((x) => ({ ...x, [k]: v }));

  const shown = meals[day];
  const setShown = (fn: (m: Meal[]) => Meal[]) => setMeals((x) => ({ ...x, [day]: fn(x[day]) }));
  const updateMeal = (k: string, fn: (m: Meal) => Meal) => setShown((ms) => ms.map((m) => (m.key === k ? fn(m) : m)));

  const mainItems = (m: Meal) => m.items.filter((i) => !i.isSwap && byId.has(i.foodId)).map((i) => ({ food: byId.get(i.foodId)!, qtyTenths: i.qtyTenths }));
  const dayTotals: Totals = sumTotals(shown.flatMap(mainItems));
  const targets = {
    kcal: day === "REST" && p.restKcalTarget ? p.restKcalTarget : p.kcalTarget,
    protein: p.proteinTargetG,
    carbs: day === "REST" && p.restCarbsTargetG ? p.restCarbsTargetG : p.carbsTargetG,
    fat: p.fatTargetG,
  };
  const tip = proteinTip(dayTotals.protein, targets.protein, foods.filter((f) => !f.archived), p.foodType);

  const addFood = (food: BuilderFood) => {
    if (!picker) return;
    updateMeal(picker.mealKey, (m) => (m.items.some((i) => i.foodId === food.id && i.isSwap === picker.isSwap) ? m : { ...m, items: [...m.items, { foodId: food.id, qtyTenths: 10, isSwap: picker.isSwap }] }));
    setPicker(null);
  };

  const save = (status: BuilderPlan["status"]) => {
    const plan = {
      ...p,
      status,
      restKcalTarget: p.hasRestDay ? p.restKcalTarget : null,
      restCarbsTargetG: p.hasRestDay ? p.restCarbsTargetG : null,
      workoutMeals: meals.WORKOUT.map((m) => ({ name: m.name, atMinute: parseMealTime(m.time), items: m.items })),
      restMeals: p.hasRestDay ? meals.REST.map((m) => ({ name: m.name, atMinute: parseMealTime(m.time), items: m.items })) : [],
    };
    start(async () => {
      const r = await saveDietPlanAction(gymSlug, planId ? { planId, plan } : { memberId, plan });
      if (!r.ok) {
        setErrors([r.error, ...Object.values(r.fieldErrors ?? {}).flat()].filter((e, i, a) => a.indexOf(e) === i));
        return void toast.error(r.error);
      }
      setErrors([]);
      toast.success(r.data.replaced ? `Saved. "${r.data.replaced}" was archived for this member.` : "Diet plan saved.");
      if (planId) router.refresh();
      else router.push(`${gymBase(gymSlug)}/diet/${r.data.planId}`);
    });
  };

  const num = (label: string, value: number | null, onChange: (n: number | null) => void, unit: string, id: string, nullable = false) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">
        {label} ({unit})
      </Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value ?? ""}
        placeholder={nullable ? "Same" : undefined}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d]/g, "");
          onChange(t === "" ? (nullable ? null : 0) : Number(t));
        }}
      />
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 gap-5">
        <Panel title="Plan">
          <fieldset disabled={readOnly || pending} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="diet-title">Title</Label>
              <Input id="diet-title" value={p.title} maxLength={DIET_LIMITS.planTitle} placeholder="Fat loss, veg + egg" onChange={(e) => set("title", e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="diet-goal">Goal</Label>
                <NativeSelect id="diet-goal" value={p.goal} onChange={(e) => set("goal", e.target.value as DietGoal)}>
                  {DIET_GOALS.map((g) => (
                    <option key={g} value={g}>
                      {DIET_GOAL_LABELS[g]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="diet-type">Food</Label>
                <NativeSelect id="diet-type" value={p.foodType} onChange={(e) => set("foodType", e.target.value as FoodType)}>
                  {FOOD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {PLAN_FOOD_TYPE_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {num("Calories", p.kcalTarget, (n) => set("kcalTarget", n ?? 0), "kcal", "t-kcal")}
              {num("Protein", p.proteinTargetG, (n) => set("proteinTargetG", n ?? 0), "g", "t-protein")}
              {num("Carbs", p.carbsTargetG, (n) => set("carbsTargetG", n ?? 0), "g", "t-carbs")}
              {num("Fat", p.fatTargetG, (n) => set("fatTargetG", n ?? 0), "g", "t-fat")}
              {num("Water", p.waterMl, (n) => set("waterMl", n ?? 0), "ml", "t-water")}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={p.hasRestDay} onChange={(e) => (set("hasRestDay", e.target.checked), !e.target.checked && setDay("WORKOUT"))} />
              Different meals on rest days
            </label>
            {p.hasRestDay && (
              <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                {num("Rest-day calories", p.restKcalTarget, (n) => set("restKcalTarget", n), "kcal", "t-rkcal", true)}
                {num("Rest-day carbs", p.restCarbsTargetG, (n) => set("restCarbsTargetG", n), "g", "t-rcarbs", true)}
              </div>
            )}
          </fieldset>
        </Panel>

        {p.hasRestDay && (
          <div role="tablist" aria-label="Day" className="inline-flex w-fit rounded-full border p-1">
            {(["WORKOUT", "REST"] as const).map((d) => (
              <button key={d} role="tab" aria-selected={day === d} type="button" onClick={() => setDay(d)} className={cn("rounded-full px-4 py-1.5 text-sm", day === d ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                {DAY_TYPE_LABELS[d]}
              </button>
            ))}
          </div>
        )}

        {shown.map((m, idx) => {
          const main = m.items.filter((i) => !i.isSwap);
          const swaps = m.items.filter((i) => i.isSwap);
          const t = sumTotals(mainItems(m));
          return (
            <section key={m.key} aria-label={m.name || `Meal ${idx + 1}`} className="rounded-[16px] border bg-card">
              <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
                <Input aria-label="Meal name" value={m.name} maxLength={DIET_LIMITS.mealName} disabled={readOnly} onChange={(e) => updateMeal(m.key, (x) => ({ ...x, name: e.target.value }))} className="h-9 w-44 font-medium" />
                <Input aria-label="Time" type="time" value={m.time} disabled={readOnly} onChange={(e) => updateMeal(m.key, (x) => ({ ...x, time: e.target.value }))} className="h-9 w-32" />
                <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                  {t.kcal} kcal · {t.protein} g protein
                </span>
                {!readOnly && (
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${m.name || "meal"}`} onClick={() => setShown((ms) => ms.filter((x) => x.key !== m.key))}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </header>
              <ul className="divide-y">
                {main.map((i) => (
                  <ItemRow key={`${i.foodId}-main`} food={byId.get(i.foodId)} item={i} planType={p.foodType} readOnly={readOnly} onQty={(q) => updateMeal(m.key, (x) => ({ ...x, items: x.items.map((y) => (y === i ? { ...y, qtyTenths: q } : y)) }))} onRemove={() => updateMeal(m.key, (x) => ({ ...x, items: x.items.filter((y) => y !== i) }))} />
                ))}
              </ul>
              {swaps.length > 0 && (
                <div className="border-t bg-muted/40 px-4 pb-1 pt-2.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Repeat className="size-3.5" aria-hidden /> Or swap with
                  </p>
                  <ul className="divide-y">
                    {swaps.map((i) => (
                      <ItemRow key={`${i.foodId}-swap`} compact food={byId.get(i.foodId)} item={i} planType={p.foodType} readOnly={readOnly} onQty={(q) => updateMeal(m.key, (x) => ({ ...x, items: x.items.map((y) => (y === i ? { ...y, qtyTenths: q } : y)) }))} onRemove={() => updateMeal(m.key, (x) => ({ ...x, items: x.items.filter((y) => y !== i) }))} />
                    ))}
                  </ul>
                </div>
              )}
              {!readOnly && (
                <div className="flex flex-wrap gap-2 border-t px-4 py-2.5">
                  <Button type="button" variant="outline" size="sm" onClick={() => setPicker({ mealKey: m.key, isSwap: false })} disabled={m.items.length >= DIET_LIMITS.itemsPerMeal}>
                    <Plus aria-hidden /> Add food
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPicker({ mealKey: m.key, isSwap: true })} disabled={!main.length || m.items.length >= DIET_LIMITS.itemsPerMeal}>
                    <Repeat aria-hidden /> Add a swap
                  </Button>
                </div>
              )}
            </section>
          );
        })}
        {!readOnly && shown.length < DIET_LIMITS.mealsPerDay && (
          <Button type="button" variant="outline" className="w-fit" onClick={() => setShown((ms) => [...ms, { key: key(), name: "", time: "", items: [] }])}>
            <Plus aria-hidden /> Add a meal
          </Button>
        )}

        <Panel title="Notes for the member">
          <Textarea aria-label="Notes for the member" value={p.notes} maxLength={DIET_LIMITS.notes} disabled={readOnly} placeholder="No sugar in tea. Dinner by 8 PM. Curd is fine, no milk." onChange={(e) => set("notes", e.target.value)} />
        </Panel>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Panel title={p.hasRestDay ? `${DAY_TYPE_LABELS[day]} total` : "Day total"}>
          <dl className="grid gap-3">
            {(
              [
                ["Calories", dayTotals.kcal, targets.kcal, " kcal"],
                ["Protein", dayTotals.protein, targets.protein, "g"],
                ["Carbs", dayTotals.carbs, targets.carbs, "g"],
                ["Fat", dayTotals.fat, targets.fat, "g"],
              ] as const
            ).map(([label, value, target, unit]) => {
              const st = targetState(value, target);
              return (
                <div key={label} className="grid gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-sm">{label}</dt>
                    <dd className="text-sm tabular-nums">
                      {value.toLocaleString("en-IN")} <span className="text-muted-foreground">/ {target.toLocaleString("en-IN")}{unit}</span>
                    </dd>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className={cn("h-full rounded-full", st.state === "on" ? "bg-emerald-600" : st.state === "short" ? "bg-amber-500" : "bg-red-600")} style={{ width: `${Math.min(100, st.pct)}%` }} />
                  </div>
                  <p className={cn("text-xs", TONE[st.state])}>{targetText(st, unit.trim() === "kcal" ? " kcal" : "g")}</p>
                </div>
              );
            })}
          </dl>
          {tip && <p className="mt-4 rounded-[10px] bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{tip}</p>}
          {errors.length > 0 && (
            <ul className="mt-4 grid gap-1 text-sm text-destructive" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <div className="mt-5 grid gap-2">
              <Button type="button" disabled={pending} onClick={() => save(planId ? p.status : "ACTIVE")}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} {planId ? "Save changes" : memberId ? "Save and give to member" : "Save plan"}
              </Button>
              {!planId && (
                <Button type="button" variant="outline" disabled={pending} onClick={() => save("DRAFT")}>
                  Save as draft
                </Button>
              )}
            </div>
          )}
        </Panel>
      </aside>

      <FoodPicker
        open={!!picker}
        onClose={() => setPicker(null)}
        isSwap={picker?.isSwap ?? false}
        mealName={shown.find((m) => m.key === picker?.mealKey)?.name ?? ""}
        foods={foods.filter((f) => !f.archived)}
        planType={p.foodType}
        onPick={addFood}
        gymSlug={gymSlug}
      />
    </div>
  );
}

function ItemRow({ food, item, planType, readOnly, onQty, onRemove, compact = false }: { food: BuilderFood | undefined; item: Item; planType: FoodType; readOnly: boolean; onQty: (q: number) => void; onRemove: () => void; compact?: boolean }) {
  if (!food) return null;
  const t = itemTotals(food, item.qtyTenths);
  const step = (d: number) => onQty(Math.min(DIET_LIMITS.qtyTenths, Math.max(5, item.qtyTenths + d)));
  return (
    <li className={cn("flex items-center gap-3", compact ? "py-2" : "px-4 py-2.5")}>
      <FoodThumb src={food.photoSrc} name={food.name} className={compact ? "size-9" : "size-11"} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          <span className="truncate">{food.name}</span>
          <FoodTypeMark type={food.foodType} />
          {!fitsPlan(food.foodType, planType) && <span className="text-xs font-normal text-amber-700 dark:text-amber-400">doesn&apos;t fit a {PLAN_FOOD_TYPE_LABELS[planType].toLowerCase()} plan</span>}
          {food.archived && <span className="text-xs font-normal text-muted-foreground">archived</span>}
        </div>
        <div className="text-xs text-muted-foreground">
          {food.portion} · {t.kcal} kcal · {t.protein} g protein
        </div>
      </div>
      <div className="flex items-center gap-1" aria-label={`Portions of ${food.name}`}>
        {!readOnly && (
          <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Half a portion less" onClick={() => step(-5)} disabled={item.qtyTenths <= 5}>
            <Minus aria-hidden />
          </Button>
        )}
        <span className="w-10 text-center text-sm tabular-nums">× {formatQty(item.qtyTenths)}</span>
        {!readOnly && (
          <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Half a portion more" onClick={() => step(5)} disabled={item.qtyTenths >= DIET_LIMITS.qtyTenths}>
            <Plus aria-hidden />
          </Button>
        )}
      </div>
      {!readOnly && (
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Remove ${food.name}`} onClick={onRemove}>
          <X aria-hidden />
        </Button>
      )}
    </li>
  );
}

function FoodPicker({ open, onClose, foods, planType, onPick, isSwap, mealName, gymSlug }: { open: boolean; onClose: () => void; foods: BuilderFood[]; planType: FoodType; onPick: (f: BuilderFood) => void; isSwap: boolean; mealName: string; gymSlug: string }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<DietCategory | null>(null);
  const [onlyFits, setOnlyFits] = useState(true);
  const list = foods.filter((f) => (!cat || f.category === cat) && (!onlyFits || fitsPlan(f.foodType, planType)) && (!q || f.name.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isSwap ? `Add a swap to ${mealName || "this meal"}` : `Add food to ${mealName || "this meal"}`}</DialogTitle>
          <DialogDescription>{isSwap ? "The member can eat this instead, and tick it as swapped." : "Tap a food. Change the portions after."}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search foods" aria-label="Search foods" className="pl-9" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[null, ...DIET_CATEGORIES].map((c) => (
            <button key={c ?? "all"} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cn("rounded-full border px-3 py-1 text-xs", cat === c ? "border-foreground bg-foreground text-background" : "hover:border-foreground/30")}>
              {c ? DIET_CATEGORY_LABELS[c] : "All"}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={onlyFits} onChange={(e) => setOnlyFits(e.target.checked)} /> Only {PLAN_FOOD_TYPE_LABELS[planType].toLowerCase()} foods
          </label>
        </div>
        {list.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No food matches.{" "}
            <a href={`${gymBase(gymSlug)}/diet/foods`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Add it in the food library
            </a>
            .
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {list.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => onPick(f)} className="flex w-full items-center gap-2 rounded-[12px] border p-2 text-left hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-ring">
                  <FoodThumb src={f.photoSrc} name={f.name} className="size-11" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{f.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {f.kcal} kcal · {grams(f.proteinDg)} g protein
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
