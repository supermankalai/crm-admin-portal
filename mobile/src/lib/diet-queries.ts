import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RequestOf, ResponseOf } from "@fitcrm/shared/api/contract";
import { useSession } from "@/hooks/use-session";
import { gymKey } from "./query";
import { api } from "./session";

/**
 * Diet plans. Everything here is `sensitive` (memory only, never written to the device's cache):
 * what a member eats, their meal photos and trainer notes.
 */

export type DietResponse = ResponseOf<"memberDiet">;
export type DietDay = Extract<DietResponse, { date: string }>;
export type DietMeal = DietDay["meals"][number];
export type ShoppingList = ResponseOf<"memberDietShopping">;
export type DietCheck = ResponseOf<"trainerDietCheck">;
export type DietCheckRow = DietCheck["rows"][number];

export const hasPlan = (d: DietResponse | undefined): d is DietDay => !!d && d.plan !== null;

function useSlug() {
  return useSession().gym?.slug ?? "none";
}

function useInvalidateDiet() {
  const slug = useSlug();
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: gymKey(slug, "diet") });
}

/** A day of the member's plan (today when no date). Photo links expire: refetch while open. */
export function useMemberDiet(date?: string) {
  const slug = useSlug();
  return useQuery({
    queryKey: gymKey(slug, "diet", "day", date ?? "today"),
    queryFn: () => api.call("memberDiet", { query: date ? { date } : {} }),
    staleTime: 60_000,
    refetchInterval: 4 * 60_000,
    meta: { sensitive: true },
  });
}

export function useLogMeal() {
  const invalidate = useInvalidateDiet();
  return useMutation({ mutationFn: (body: RequestOf<"memberLogMeal">["body"]) => api.call("memberLogMeal", { body }), onSettled: invalidate });
}

export function useUndoMeal() {
  const invalidate = useInvalidateDiet();
  return useMutation({ mutationFn: (body: RequestOf<"memberUndoMeal">["body"]) => api.call("memberUndoMeal", { body }), onSettled: invalidate });
}

export function useSetWater() {
  const invalidate = useInvalidateDiet();
  return useMutation({ mutationFn: (body: RequestOf<"memberDietWater">["body"]) => api.call("memberDietWater", { body }), onSettled: invalidate });
}

export function useSetDayType() {
  const invalidate = useInvalidateDiet();
  return useMutation({ mutationFn: (body: RequestOf<"memberDietDayType">["body"]) => api.call("memberDietDayType", { body }), onSettled: invalidate });
}

export function useMealPhoto() {
  const invalidate = useInvalidateDiet();
  return useMutation({
    mutationFn: ({ mealId, onDate, uri }: { mealId: string; onDate: string; uri: string }) =>
      api.call("memberMealPhoto", { params: { mealId }, body: { onDate }, file: { uri, name: "meal.jpg", type: "image/jpeg" } }),
    onSuccess: invalidate,
  });
}

export function useShoppingList(days: 3 | 7) {
  const slug = useSlug();
  return useQuery({
    queryKey: gymKey(slug, "diet", "shopping", String(days)),
    queryFn: () => api.call("memberDietShopping", { query: { days: String(days) as "3" | "7" } }),
    meta: { sensitive: true },
  });
}

export function useDietCheck() {
  const slug = useSlug();
  return useQuery({ queryKey: gymKey(slug, "diet", "check"), queryFn: () => api.call("trainerDietCheck"), meta: { sensitive: true } });
}
