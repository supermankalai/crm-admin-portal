import type { RowTone } from "@/domain/member-list";
import type { WorkoutPlanFormValues } from "@/lib/validation/fitness";

/** Shared by the workout pages (server) and the plan editor (client). */

export const PLAN_STATUS: Record<"ACTIVE" | "DRAFT" | "ARCHIVED", { label: string; tone: RowTone }> = {
  ACTIVE: { label: "Active", tone: "good" },
  DRAFT: { label: "Draft", tone: "info" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export const blankExercise = () => ({ name: "", sets: "3", reps: "10", restSeconds: "60", notes: "" });
export const blankDay = (n: number) => ({ title: `Day ${String.fromCharCode(65 + n)}`, exercises: [blankExercise()] });
export const BLANK_PLAN: WorkoutPlanFormValues = { title: "", notes: "", status: "ACTIVE", days: [blankDay(0)] };
