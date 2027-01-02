import "server-only";
import { builtinPhotoPath } from "@/domain/diet";
import type { FoodView } from "@/server/services/diet/foods";
import type { memberDiet, memberShopping } from "@/server/services/diet/member";
import { signedFilePath, signedMealPhotoPath } from "./files";

/** Diet views → mobile API shapes: photo links signed for the caller. */

type Viewer = { userId: string; gymId: string };

export function mobileFood(f: FoodView, v: Viewer) {
  const { photoId, builtinKey: _key, archived: _archived, ...rest } = f;
  return { ...rest, photoUrl: photoId ? signedFilePath(photoId, v.userId, v.gymId) : f.builtinKey ? builtinPhotoPath(f.builtinKey) : null };
}

export function mobileDiet(d: Awaited<ReturnType<typeof memberDiet>>, v: Viewer) {
  if (!("meals" in d) || !d.meals) return { plan: null };
  return {
    ...d,
    meals: d.meals.map((m) => ({
      ...m,
      items: m.items.map((i) => ({ ...i, food: mobileFood(i.food, v) })),
      log: m.log ? { status: m.log.status, swapFoodId: m.log.swapFoodId, photoUrl: m.log.hasPhoto ? signedMealPhotoPath(m.log.id, v.userId, v.gymId) : null } : null,
    })),
  };
}

export function mobileShopping(s: Awaited<ReturnType<typeof memberShopping>>, v: Viewer) {
  return { ...s, groups: s.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, food: mobileFood(r.food, v) })) })) };
}
