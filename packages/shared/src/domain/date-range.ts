import { addDays, type DateString } from "./dates";

/** The quick date ranges offered above money lists and reports; each ends today. */
export const RANGE_PRESETS = ["month", "30d", "90d"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_PRESET_LABELS: Record<RangePreset | "custom", string> = {
  month: "This month",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  custom: "Custom",
};

export function rangePreset(key: RangePreset, today: DateString): { from: DateString; to: DateString } {
  if (key === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: addDays(today, key === "30d" ? -29 : -89), to: today };
}

/** Which preset a range is (this month wins a tie), or "custom". */
export function presetFor(from: DateString, to: DateString, today: DateString): RangePreset | "custom" {
  return RANGE_PRESETS.find((key) => {
    const r = rangePreset(key, today);
    return r.from === from && r.to === to;
  }) ?? "custom";
}
