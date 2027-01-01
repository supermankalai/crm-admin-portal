import { addDays, type DateString } from "./dates";

/**
 * Diet plans: a gym's food library (with 34 built-in Indian foods and their photos), plans made of
 * meals for a workout day and a rest day, and what members log against them. Pure rules shared by
 * the web app, its API and the phone app.
 *
 * Numbers: calories are whole kcal; protein, carbs and fat are tenths of a gram ("Dg": 52 = 5.2 g);
 * a quantity is tenths of a portion (15 = one and a half portions).
 */

export const DIET_CATEGORIES = ["BREAKFAST", "PROTEIN", "CARBS", "FRUITS_NUTS", "SIDES_DRINKS"] as const;
export type DietCategory = (typeof DIET_CATEGORIES)[number];
export const DIET_CATEGORY_LABELS: Record<DietCategory, string> = {
  BREAKFAST: "Breakfast",
  PROTEIN: "Protein",
  CARBS: "Carbs",
  FRUITS_NUTS: "Fruits & nuts",
  SIDES_DRINKS: "Sides & drinks",
};

export const FOOD_TYPES = ["VEG", "EGG", "NON_VEG"] as const;
export type FoodType = (typeof FOOD_TYPES)[number];
/** What a food is. */
export const FOOD_TYPE_LABELS: Record<FoodType, string> = { VEG: "Veg", EGG: "Egg", NON_VEG: "Non-veg" };
/** What a plan allows: an egg plan also has veg food, a non-veg plan has everything. */
export const PLAN_FOOD_TYPE_LABELS: Record<FoodType, string> = { VEG: "Veg", EGG: "Veg + egg", NON_VEG: "Non-veg" };

export const DIET_GOALS = ["FAT_LOSS", "MUSCLE_GAIN", "MAINTAIN", "GENERAL"] as const;
export type DietGoal = (typeof DIET_GOALS)[number];
export const DIET_GOAL_LABELS: Record<DietGoal, string> = { FAT_LOSS: "Fat loss", MUSCLE_GAIN: "Muscle gain", MAINTAIN: "Maintain", GENERAL: "General" };

export const DAY_TYPES = ["WORKOUT", "REST"] as const;
export type DayType = (typeof DAY_TYPES)[number];
export const DAY_TYPE_LABELS: Record<DayType, string> = { WORKOUT: "Workout day", REST: "Rest day" };

export const MEAL_LOG_STATUSES = ["AS_PLANNED", "SWAPPED", "SKIPPED"] as const;
export type MealLogStatus = (typeof MEAL_LOG_STATUSES)[number];
export const MEAL_LOG_LABELS: Record<MealLogStatus, string> = { AS_PLANNED: "As planned", SWAPPED: "Swapped", SKIPPED: "Skipped or ate out" };

/** Limits shared by the forms, the API and the database checks. */
export const DIET_LIMITS = {
  foodName: 60,
  portion: 60,
  kcal: 3000,
  gramsDg: 3000, // 300 g of protein, carbs or fat in one portion
  planTitle: 80,
  notes: 1000,
  mealName: 40,
  mealsPerDay: 10,
  itemsPerMeal: 12,
  qtyTenths: 200, // up to 20 portions
  kcalTarget: [800, 6000] as const,
  proteinTarget: [20, 400] as const,
  carbsTarget: [20, 900] as const,
  fatTarget: [10, 300] as const,
  waterMl: [500, 8000] as const,
  glassMl: 250,
};

/** A total within 5% of its target, either way, is on target. */
export const TARGET_TOLERANCE = 0.05;

// ─────────────────────────────── Built-in foods ───────────────────────────────

export type FoodCredit = { author: string; licence: string; file: string };
export type BuiltinFood = {
  key: string;
  name: string;
  category: DietCategory;
  foodType: FoodType;
  portion: string;
  kcal: number;
  proteinDg: number;
  carbsDg: number;
  fatDg: number;
  credit: FoodCredit;
};

/**
 * Common Indian gym foods every gym's library starts with. Values are approximate (IFCT 2017, NIN)
 * and each gym can change them. Photos are in public/foods/<key>.jpg, from Wikimedia Commons under
 * the licence named: keep the credits list reachable wherever the photos show.
 */
export const BUILTIN_FOODS: readonly BuiltinFood[] = [
  { key: "idli", name: "Idli", category: "BREAKFAST", foodType: "VEG", portion: "2 pieces (100 g)", kcal: 140, proteinDg: 40, carbsDg: 300, fatDg: 5, credit: { author: "Soumya dey at English Wikipedia", licence: "CC BY-SA 3.0", file: "Idli Sambar.JPG" } },
  { key: "dosa", name: "Plain dosa", category: "BREAKFAST", foodType: "VEG", portion: "1 medium (80 g)", kcal: 170, proteinDg: 40, carbsDg: 280, fatDg: 50, credit: { author: "Vee Satayamas from Bangkok, Thailand", licence: "CC BY 2.0", file: "Dosa at Sri Ganesha Restauran, Bangkok (44570742744).jpg" } },
  { key: "pesarattu", name: "Pesarattu", category: "BREAKFAST", foodType: "VEG", portion: "1 medium (90 g)", kcal: 180, proteinDg: 90, carbsDg: 260, fatDg: 40, credit: { author: "Ryallabandi at en.wikipedia", licence: "CC BY-SA 3.0", file: "Pesarattu.jpg" } },
  { key: "upma", name: "Rava upma", category: "BREAKFAST", foodType: "VEG", portion: "1 cup (200 g)", kcal: 250, proteinDg: 60, carbsDg: 380, fatDg: 80, credit: { author: "Thamizhpparithi Maari", licence: "CC BY-SA 4.0", file: "A photo of Upma.jpg" } },
  { key: "poha", name: "Poha", category: "BREAKFAST", foodType: "VEG", portion: "1 cup (180 g)", kcal: 250, proteinDg: 50, carbsDg: 450, fatDg: 60, credit: { author: "Mahi Gajwani", licence: "CC BY-SA 4.0", file: "Kanda Poha-Diu-DSC003.jpg" } },
  { key: "oats", name: "Oats", category: "BREAKFAST", foodType: "VEG", portion: "40 g dry, with water", kcal: 150, proteinDg: 50, carbsDg: 270, fatDg: 30, credit: { author: "Bill Ebbesen", licence: "Copyrighted free use", file: "Oatmeal.jpg" } },
  { key: "ragi", name: "Ragi mudde", category: "BREAKFAST", foodType: "VEG", portion: "1 ball (150 g)", kcal: 180, proteinDg: 40, carbsDg: 380, fatDg: 10, credit: { author: "Vsigamany", licence: "CC BY-SA 4.0", file: "RAGI MUDDE.JPG" } },
  { key: "omelette", name: "Omelette", category: "BREAKFAST", foodType: "EGG", portion: "2 eggs, little oil", kcal: 190, proteinDg: 130, carbsDg: 10, fatDg: 150, credit: { author: "Renee Comet (photographer)", licence: "Public domain", file: "FoodOmelete.jpg" } },
  { key: "egg", name: "Boiled egg", category: "PROTEIN", foodType: "EGG", portion: "1 large egg", kcal: 78, proteinDg: 60, carbsDg: 6, fatDg: 50, credit: { author: "Amin", licence: "CC BY-SA 4.0", file: "Soft-boiled-egg.jpg" } },
  { key: "paneer", name: "Paneer", category: "PROTEIN", foodType: "VEG", portion: "100 g", kcal: 265, proteinDg: 180, carbsDg: 30, fatDg: 200, credit: { author: "Sonja Pauen - Stanhopea", licence: "CC BY 2.0 de", file: "Panir Paneer Indian cheese fresh.jpg" } },
  { key: "chicken", name: "Grilled chicken", category: "PROTEIN", foodType: "NON_VEG", portion: "150 g", kcal: 250, proteinDg: 400, carbsDg: 20, fatDg: 80, credit: { author: "kspoddar", licence: "CC BY-SA 2.0", file: "Chickentandoori.jpg" } },
  { key: "fish", name: "Fish curry", category: "PROTEIN", foodType: "NON_VEG", portion: "1 cup, 150 g fish", kcal: 220, proteinDg: 280, carbsDg: 60, fatDg: 90, credit: { author: "Ferdous", licence: "CC BY-SA 4.0", file: "Ilish fish curry in Bangladesh .jpg" } },
  { key: "soya", name: "Soya chunks", category: "PROTEIN", foodType: "VEG", portion: "50 g dry", kcal: 170, proteinDg: 260, carbsDg: 160, fatDg: 3, credit: { author: "Polyparadigm", licence: "Public domain", file: "Textured vegetable protein.jpg" } },
  { key: "dal", name: "Dal", category: "PROTEIN", foodType: "VEG", portion: "1 cup cooked", kcal: 180, proteinDg: 100, carbsDg: 280, fatDg: 30, credit: { author: "Yummy O Yummy", licence: "CC BY 2.0", file: "Dal Fry (15295329183).jpg" } },
  { key: "chana", name: "Chana masala", category: "PROTEIN", foodType: "VEG", portion: "1 cup", kcal: 270, proteinDg: 120, carbsDg: 400, fatDg: 70, credit: { author: "Simon Law (sfllaw) from Montréal, QC, Canada", licence: "CC BY-SA 2.0", file: "Chana masala.jpg" } },
  { key: "rajma", name: "Rajma", category: "PROTEIN", foodType: "VEG", portion: "1 cup", kcal: 240, proteinDg: 130, carbsDg: 400, fatDg: 30, credit: { author: "Gaurav Nemade", licence: "CC BY-SA 2.0", file: "Rajma Masala (32081557778).jpg" } },
  { key: "sundal", name: "Sundal", category: "PROTEIN", foodType: "VEG", portion: "1 cup", kcal: 200, proteinDg: 100, carbsDg: 300, fatDg: 50, credit: { author: "Sannidhishetty", licence: "CC BY-SA 4.0", file: "Kadle Usli.jpg" } },
  { key: "sprouts", name: "Sprouts", category: "PROTEIN", foodType: "VEG", portion: "1 bowl (100 g)", kcal: 100, proteinDg: 70, carbsDg: 170, fatDg: 10, credit: { author: "Wikimedia Commons contributor", licence: "CC BY-SA 3.0", file: "Organic mixed beans shoots.jpg" } },
  { key: "curd", name: "Curd", category: "PROTEIN", foodType: "VEG", portion: "1 cup (200 g)", kcal: 120, proteinDg: 70, carbsDg: 90, fatDg: 60, credit: { author: "Goumisao", licence: "CC BY-SA 4.0", file: "Curd in a traditional Manipuri earthen pot.JPG" } },
  { key: "brownrice", name: "Brown rice", category: "CARBS", foodType: "VEG", portion: "1 cup cooked", kcal: 215, proteinDg: 50, carbsDg: 450, fatDg: 20, credit: { author: "Wikimedia Commons contributor", licence: "CC BY-SA 2.0 de", file: "Reis - Sorte C voll.jpg" } },
  { key: "chapati", name: "Chapati", category: "CARBS", foodType: "VEG", portion: "1 medium, no ghee", kcal: 105, proteinDg: 30, carbsDg: 180, fatDg: 25, credit: { author: "KittyKaht from Hong Kong, Hong Kong", licence: "CC BY-SA 2.0", file: "2 Chapati warm and ready to be eaten.jpg" } },
  { key: "millet", name: "Millet rice", category: "CARBS", foodType: "VEG", portion: "1 cup cooked", kcal: 200, proteinDg: 60, carbsDg: 410, fatDg: 20, credit: { author: "T.K. Naliaka", licence: "CC BY-SA 4.0", file: "Millet - grains unmilled milled.jpg" } },
  { key: "sweetpotato", name: "Sweet potato", category: "CARBS", foodType: "VEG", portion: "150 g boiled", kcal: 130, proteinDg: 24, carbsDg: 300, fatDg: 2, credit: { author: "Llez", licence: "CC BY-SA 3.0", file: "Ipomoea batatas 006.JPG" } },
  { key: "curdrice", name: "Curd rice", category: "CARBS", foodType: "VEG", portion: "1 cup", kcal: 230, proteinDg: 60, carbsDg: 350, fatDg: 70, credit: { author: "Sudharshan Shanmugasundaram", licence: "CC BY-SA 4.0", file: "Curd Rice.jpg" } },
  { key: "banana", name: "Banana", category: "FRUITS_NUTS", foodType: "VEG", portion: "1 medium", kcal: 105, proteinDg: 13, carbsDg: 270, fatDg: 4, credit: { author: "TimothyPilgrim", licence: "CC BY-SA 3.0", file: "Bananavarieties.jpg" } },
  { key: "apple", name: "Apple", category: "FRUITS_NUTS", foodType: "VEG", portion: "1 medium", kcal: 95, proteinDg: 5, carbsDg: 250, fatDg: 3, credit: { author: "Abhijit Tembhekar from Mumbai, India", licence: "CC BY 2.0", file: "Red Apple.jpg" } },
  { key: "guava", name: "Guava", category: "FRUITS_NUTS", foodType: "VEG", portion: "1 medium", kcal: 68, proteinDg: 26, carbsDg: 140, fatDg: 10, credit: { author: "Ivar Leidus", licence: "CC BY-SA 4.0", file: "Guava pink fruit.jpg" } },
  { key: "almond", name: "Almonds", category: "FRUITS_NUTS", foodType: "VEG", portion: "10 pieces", kcal: 70, proteinDg: 25, carbsDg: 25, fatDg: 60, credit: { author: "Ivar Leidus", licence: "CC BY-SA 4.0", file: "Almonds - in shell, shell cracked open, shelled, blanched.jpg" } },
  { key: "peanutbutter", name: "Peanut butter", category: "FRUITS_NUTS", foodType: "VEG", portion: "1 tablespoon", kcal: 95, proteinDg: 40, carbsDg: 30, fatDg: 80, credit: { author: "Famartin", licence: "CC BY-SA 4.0", file: "2020-03-24 20 57 22 An open jar of Skippy Creamy Peanut Butter in the Dulles section of Sterling, Loudoun County, Virginia.jpg" } },
  { key: "sambar", name: "Sambar", category: "SIDES_DRINKS", foodType: "VEG", portion: "1 cup", kcal: 130, proteinDg: 60, carbsDg: 180, fatDg: 40, credit: { author: "Kalaiselvi Murugesan", licence: "CC BY-SA 4.0", file: "Pumpkin sambar.JPG" } },
  { key: "rasam", name: "Rasam", category: "SIDES_DRINKS", foodType: "VEG", portion: "1 cup", kcal: 60, proteinDg: 20, carbsDg: 90, fatDg: 20, credit: { author: "Miansari66", licence: "Public domain", file: "Rasam.JPG" } },
  { key: "poriyal", name: "Beans poriyal", category: "SIDES_DRINKS", foodType: "VEG", portion: "1 cup", kcal: 100, proteinDg: 30, carbsDg: 100, fatDg: 50, credit: { author: "VinPrasad", licence: "CC BY-SA 4.0", file: "Poriyal.jpg" } },
  { key: "salad", name: "Cucumber kosambari", category: "SIDES_DRINKS", foodType: "VEG", portion: "1 cup", kcal: 80, proteinDg: 40, carbsDg: 100, fatDg: 30, credit: { author: "Pamri", licence: "Public domain", file: "Cucumber kosambri.jpg" } },
  { key: "buttermilk", name: "Buttermilk", category: "SIDES_DRINKS", foodType: "VEG", portion: "1 glass (250 ml)", kcal: 50, proteinDg: 30, carbsDg: 40, fatDg: 20, credit: { author: "Nitin", licence: "CC BY-SA 2.0", file: "Mint lassi.jpg" } },
];

export const builtinPhotoPath = (key: string) => `/foods/${key}.jpg`;
export const creditSourceUrl = (file: string) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`;

// ─────────────────────────────── Amounts ───────────────────────────────

export type FoodNutrition = { kcal: number; proteinDg: number; carbsDg: number; fatDg: number };
export type Totals = { kcal: number; protein: number; carbs: number; fat: number };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** "1.5", "2", "0.5". */
export function formatQty(qtyTenths: number): string {
  return String(qtyTenths / 10);
}

/** "2 pieces (100 g)" for one portion, "1.5 × 2 pieces (100 g)" otherwise. */
export function qtyLabel(qtyTenths: number, portion: string): string {
  return qtyTenths === 10 ? portion : `${formatQty(qtyTenths)} × ${portion}`;
}

/** Grams as shown: "5.2", "12". */
export const grams = (dg: number) => String(round1(dg / 10));

export function itemTotals(food: FoodNutrition, qtyTenths: number): Totals {
  const q = qtyTenths / 10;
  return { kcal: Math.round(food.kcal * q), protein: round1((food.proteinDg * q) / 10), carbs: round1((food.carbsDg * q) / 10), fat: round1((food.fatDg * q) / 10) };
}

/** Totals of the foods eaten (not the "or swap with" ones). */
export function sumTotals(items: { food: FoodNutrition; qtyTenths: number }[]): Totals {
  let kcal = 0, p = 0, c = 0, f = 0;
  for (const { food, qtyTenths } of items) {
    const q = qtyTenths / 10;
    kcal += food.kcal * q; p += food.proteinDg * q; c += food.carbsDg * q; f += food.fatDg * q;
  }
  return { kcal: Math.round(kcal), protein: round1(p / 10), carbs: round1(c / 10), fat: round1(f / 10) };
}

export type TargetState = { state: "on" | "short" | "over"; diff: number; pct: number };

/** How a total compares with its target: on target within 5%, else how far short or over. */
export function targetState(value: number, target: number): TargetState {
  if (target <= 0) return { state: "on", diff: 0, pct: 100 };
  const ratio = value / target;
  const pct = Math.round(ratio * 100);
  if (Math.abs(ratio - 1) <= TARGET_TOLERANCE) return { state: "on", diff: 0, pct };
  return { state: ratio < 1 ? "short" : "over", diff: Math.round(Math.abs(target - value)), pct };
}

/** "On target", "17g short", "120 over". */
export function targetText(t: TargetState, unit = ""): string {
  return t.state === "on" ? "On target" : `${t.diff}${unit} ${t.state}`;
}

/**
 * A tip when protein is more than 5 g short: the two library foods with the most protein per
 * portion that fit the plan's food type, e.g. "Add Soya chunks, 50 g dry (26g) or Grilled chicken, 150 g (40g)."
 */
export function proteinTip(totalProtein: number, target: number, library: { name: string; portion: string; proteinDg: number; foodType: FoodType }[], planType: FoodType): string | null {
  const short = Math.round(target - totalProtein);
  if (short <= 5) return null;
  const ok = (t: FoodType) => planType === "NON_VEG" || t === "VEG" || (planType === "EGG" && t === "EGG");
  const best = library.filter((f) => ok(f.foodType) && f.proteinDg >= 50).sort((a, b) => b.proteinDg - a.proteinDg).slice(0, 2);
  const head = `Protein is ${short}g short of the target.`;
  if (!best.length) return head;
  return `${head} Add ${best.map((f) => `${f.name}, ${f.portion} (${grams(f.proteinDg)}g)`).join(" or ")}.`;
}

/** Whether a food may go in a plan of this food type. */
export function fitsPlan(foodType: FoodType, planType: FoodType): boolean {
  return planType === "NON_VEG" || foodType === "VEG" || (planType === "EGG" && foodType === "EGG");
}

// ─────────────────────────────── Meal times ───────────────────────────────

/** 390 → "6:30 AM". */
export function mealTimeLabel(atMinute: number | null): string {
  if (atMinute == null) return "";
  const h = Math.floor(atMinute / 60), m = atMinute % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "18:30" (a time input) → 1110; anything else → null. */
export function parseMealTime(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 1110 → "18:30", for a time input. */
export function mealTimeInput(atMinute: number | null): string {
  if (atMinute == null) return "";
  return `${String(Math.floor(atMinute / 60)).padStart(2, "0")}:${String(atMinute % 60).padStart(2, "0")}`;
}

// ─────────────────────────────── Followed ───────────────────────────────

export type GridMeal = { id: string; name: string };
export type CellState = MealLogStatus | "OPEN" | "LATER" | "NONE";

/**
 * A week of meals against what the member logged. Rows are meal names (workout-day meals first,
 * then rest-day meals with other names); a date uses its own day type's meals.
 *
 * Followed % counts meals on earlier dates, plus today's meals already logged, so a member isn't
 * marked down for lunch at 9 in the morning. "As planned" and "swapped" both count as followed.
 */
export function weekGrid(input: {
  dates: DateString[];
  today: DateString;
  /** The plan's first day: earlier dates show nothing and don't count. */
  from?: DateString;
  workoutMeals: GridMeal[];
  restMeals: GridMeal[];
  hasRestDay: boolean;
  dayTypes: Record<DateString, DayType>;
  logs: Record<string, MealLogStatus>; // key `${mealId}|${date}`
}) {
  // A day with two meals of the same name ("Snack" twice) labels the second one "Snack (2)".
  const labelled = (meals: GridMeal[]) => meals.map((m, i) => {
    const n = meals.slice(0, i + 1).filter((x) => x.name === m.name).length;
    return { ...m, label: n > 1 ? `${m.name} (${n})` : m.name };
  });
  const workout = labelled(input.workoutMeals), rest = labelled(input.restMeals);
  const names: string[] = [];
  for (const m of [...workout, ...(input.hasRestDay ? rest : [])]) if (!names.includes(m.label)) names.push(m.label);
  const mealsOn = (d: DateString) => (input.hasRestDay && input.dayTypes[d] === "REST" ? rest : workout);
  let counted = 0, followed = 0;
  const missed = new Map<string, number>();
  const rows = names.map((name) => ({
    name,
    cells: input.dates.map((date) => {
      const meal = mealsOn(date).find((m) => m.label === name);
      if (!meal || (input.from && date < input.from)) return { date, state: "NONE" as CellState };
      const logged = input.logs[`${meal.id}|${date}`];
      if (date > input.today) return { date, state: "LATER" as CellState };
      if (date === input.today && !logged) return { date, state: "OPEN" as CellState };
      counted++;
      if (logged === "AS_PLANNED" || logged === "SWAPPED") followed++;
      else missed.set(name, (missed.get(name) ?? 0) + 1);
      return { date, state: (logged ?? "OPEN") as CellState };
    }),
  }));
  let mostMissed: { name: string; times: number } | null = null;
  for (const [name, times] of missed) if (times >= 2 && (!mostMissed || times > mostMissed.times)) mostMissed = { name, times };
  return { rows, counted, followed, pct: counted ? Math.round((followed / counted) * 100) : null, mostMissed };
}

/** Monday to Sunday of the week holding this date. */
export function weekDates(date: DateString): DateString[] {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const monday = addDays(date, dow === 0 ? -6 : 1 - dow);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// ─────────────────────────────── Shopping ───────────────────────────────

/**
 * Portions of each food for the next `days` days of workout-day meals (swap foods left out),
 * grouped by category in library order. "21 × 2 pieces (100 g)".
 */
export function shoppingList<F extends { id: string; name: string; category: DietCategory; portion: string }>(meals: { items: { food: F; qtyTenths: number; isSwap: boolean }[] }[], days: number) {
  const byFood = new Map<string, { food: F; tenths: number }>();
  for (const meal of meals)
    for (const it of meal.items) {
      if (it.isSwap) continue;
      const row = byFood.get(it.food.id) ?? { food: it.food, tenths: 0 };
      row.tenths += it.qtyTenths * days;
      byFood.set(it.food.id, row);
    }
  return DIET_CATEGORIES.map((category) => ({
    category,
    label: DIET_CATEGORY_LABELS[category],
    rows: [...byFood.values()].filter((r) => r.food.category === category).map((r) => ({ food: r.food, tenths: r.tenths, label: qtyLabel(r.tenths, r.food.portion) })),
  })).filter((g) => g.rows.length);
}

/** Water: glasses of 250 ml. 3000 ml → 12. */
export const glassesFor = (ml: number) => Math.round(ml / DIET_LIMITS.glassMl);
/** 10 glasses → "2.5". */
export const litres = (glasses: number) => String(round1((glasses * DIET_LIMITS.glassMl) / 1000));
