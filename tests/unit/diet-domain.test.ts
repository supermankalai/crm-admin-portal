import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_FOODS, builtinPhotoPath, fitsPlan, formatQty, itemTotals, litres, glassesFor, mealTimeInput, mealTimeLabel, parseMealTime,
  proteinTip, qtyLabel, shoppingList, sumTotals, targetState, targetText, weekDates, weekGrid,
} from "@/domain/diet";

const food = (key: string) => BUILTIN_FOODS.find((f) => f.key === key)!;

describe("built-in foods", () => {
  it("has 34 foods with unique keys, a photo and a credit each", () => {
    expect(BUILTIN_FOODS).toHaveLength(34);
    expect(new Set(BUILTIN_FOODS.map((f) => f.key)).size).toBe(34);
    for (const f of BUILTIN_FOODS) {
      expect(existsSync(path.join(process.cwd(), "public", builtinPhotoPath(f.key)))).toBe(true);
      expect(f.credit.author.length).toBeGreaterThan(1);
      expect(f.credit.licence).toMatch(/^(CC BY|CC0|Public domain|Copyrighted free use)/);
    }
  });
});

describe("amounts", () => {
  it("labels quantities by portion", () => {
    expect(formatQty(15)).toBe("1.5");
    expect(qtyLabel(10, "2 pieces (100 g)")).toBe("2 pieces (100 g)");
    expect(qtyLabel(15, "2 pieces (100 g)")).toBe("1.5 × 2 pieces (100 g)");
  });

  it("totals a meal from tenths of portions", () => {
    expect(itemTotals(food("idli"), 15)).toEqual({ kcal: 210, protein: 6, carbs: 45, fat: 0.8 });
    const t = sumTotals([{ food: food("idli"), qtyTenths: 15 }, { food: food("sambar"), qtyTenths: 10 }, { food: food("egg"), qtyTenths: 20 }]);
    expect(t).toEqual({ kcal: 496, protein: 24, carbs: 64.2, fat: 14.8 });
  });

  it("calls a total on target within 5%, else says how far off", () => {
    expect(targetState(1822, 1800).state).toBe("on");
    expect(targetState(83, 100)).toEqual({ state: "short", diff: 17, pct: 83 });
    expect(targetText(targetState(83, 100), "g")).toBe("17g short");
    expect(targetText(targetState(2000, 1800))).toBe("200 over");
  });

  it("suggests protein foods that fit the plan", () => {
    const lib = BUILTIN_FOODS.map((f) => ({ name: f.name, portion: f.portion, proteinDg: f.proteinDg, foodType: f.foodType }));
    expect(proteinTip(95, 100, lib, "VEG")).toBeNull();
    const veg = proteinTip(83, 100, lib, "VEG")!;
    expect(veg).toContain("17g short");
    expect(veg).toContain("Soya chunks");
    expect(veg).not.toContain("chicken");
    expect(proteinTip(83, 100, lib, "NON_VEG")).toContain("Grilled chicken");
  });

  it("keeps egg out of veg plans and meat out of egg plans", () => {
    expect(fitsPlan("EGG", "VEG")).toBe(false);
    expect(fitsPlan("EGG", "EGG")).toBe(true);
    expect(fitsPlan("NON_VEG", "EGG")).toBe(false);
    expect(fitsPlan("NON_VEG", "NON_VEG")).toBe(true);
  });

  it("counts water in 250 ml glasses", () => {
    expect(glassesFor(3000)).toBe(12);
    expect(litres(10)).toBe("2.5");
  });
});

describe("meal times", () => {
  it("shows and reads times", () => {
    expect(mealTimeLabel(390)).toBe("6:30 AM");
    expect(mealTimeLabel(720)).toBe("12:00 PM");
    expect(mealTimeLabel(0)).toBe("12:00 AM");
    expect(mealTimeLabel(null)).toBe("");
    expect(parseMealTime("18:30")).toBe(1110);
    expect(parseMealTime("25:00")).toBeNull();
    expect(mealTimeInput(1110)).toBe("18:30");
  });
});

describe("week grid", () => {
  const W = [{ id: "w1", name: "Breakfast" }, { id: "w2", name: "Lunch" }, { id: "w3", name: "Before workout" }];
  const R = [{ id: "r1", name: "Breakfast" }, { id: "r2", name: "Lunch" }];
  const dates = weekDates("2027-01-02");

  it("runs Monday to Sunday", () => {
    expect(dates).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(weekDates("2027-01-03")[0]).toBe("2026-12-28");
  });

  it("counts earlier days fully and today only for meals logged", () => {
    const g = weekGrid({
      dates, today: "2027-01-02", workoutMeals: W, restMeals: R, hasRestDay: true,
      dayTypes: { "2026-12-29": "REST" },
      logs: { "w1|2026-12-28": "AS_PLANNED", "w2|2026-12-28": "SWAPPED", "w3|2026-12-28": "SKIPPED", "r1|2026-12-29": "AS_PLANNED", "r2|2026-12-29": "AS_PLANNED", "w1|2027-01-02": "AS_PLANNED" },
    });
    expect(g.rows.map((r) => r.name)).toEqual(["Breakfast", "Lunch", "Before workout"]);
    // Rest day has no "Before workout"
    expect(g.rows[2].cells[1].state).toBe("NONE");
    expect(g.rows[0].cells[5].state).toBe("AS_PLANNED");
    expect(g.rows[1].cells[5].state).toBe("OPEN");
    expect(g.rows[0].cells[6].state).toBe("LATER");
    // Mon 3 + Tue 2 + Wed–Fri 3 each + today 1 logged = 15 counted; followed: Mon 2, Tue 2, today 1.
    expect(g.counted).toBe(15);
    expect(g.followed).toBe(5);
    expect(g.pct).toBe(33);
    expect(g.mostMissed).toEqual({ name: "Before workout", times: 4 });
  });

  it("has no percent before anything is due", () => {
    const g = weekGrid({ dates: weekDates("2026-12-28"), today: "2026-12-28", workoutMeals: W, restMeals: [], hasRestDay: false, dayTypes: {}, logs: {} });
    expect(g.pct).toBeNull();
  });

  it("doesn't count days before the plan started", () => {
    // Given on Thursday; today is Friday and Friday's breakfast is done.
    const logs = { "b|2027-01-01": "AS_PLANNED" as const };
    const g = weekGrid({ dates: weekDates("2027-01-01"), today: "2027-01-01", from: "2026-12-31", workoutMeals: [{ id: "b", name: "Breakfast" }], restMeals: [], hasRestDay: false, dayTypes: {}, logs });
    expect(g.rows[0].cells.map((c) => c.state)).toEqual(["NONE", "NONE", "NONE", "OPEN", "AS_PLANNED", "LATER", "LATER"]);
    expect(g).toMatchObject({ counted: 2, followed: 1, pct: 50 });
  });

  it("counts two meals with the same name separately", () => {
    const snacks = [{ id: "s1", name: "Snack" }, { id: "s2", name: "Snack" }];
    const logs = { "s1|2026-12-28": "AS_PLANNED" as const, "s2|2026-12-28": "SKIPPED" as const };
    const g = weekGrid({ dates: ["2026-12-28"], today: "2026-12-29", workoutMeals: snacks, restMeals: [], hasRestDay: false, dayTypes: {}, logs });
    expect(g.rows.map((r) => [r.name, r.cells[0].state])).toEqual([["Snack", "AS_PLANNED"], ["Snack (2)", "SKIPPED"]]);
    expect(g).toMatchObject({ counted: 2, followed: 1, pct: 50 });
  });
});

describe("shopping list", () => {
  it("adds up portions for the days, leaving out swap foods", () => {
    const F = (k: string) => ({ ...food(k), id: k });
    const list = shoppingList([
      { items: [{ food: F("idli"), qtyTenths: 15, isSwap: false }, { food: F("egg"), qtyTenths: 20, isSwap: false }, { food: F("oats"), qtyTenths: 10, isSwap: true }] },
      { items: [{ food: F("egg"), qtyTenths: 10, isSwap: false }] },
    ], 7);
    expect(list.map((g) => g.label)).toEqual(["Breakfast", "Protein"]);
    expect(list[0].rows[0].label).toBe("10.5 × 2 pieces (100 g)");
    expect(list[1].rows[0]).toMatchObject({ tenths: 210, label: "21 × 1 large egg" });
  });
});
