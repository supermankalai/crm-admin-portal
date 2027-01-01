import type { Metadata } from "next";
import Link from "next/link";
import { Salad } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DIET_CATEGORIES, DIET_CATEGORY_LABELS, FOOD_TYPES, FOOD_TYPE_LABELS } from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { dietFoodFiltersSchema } from "@/lib/validation/diet";
import { cn } from "@/lib/utils";
import { listFoods } from "@/server/services/diet/foods";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { DietTabs, foodPhotoSrc } from "../diet-shared";
import { FoodDialog } from "./food-dialog";

export const metadata: Metadata = { title: "Food library" };

/** The gym's foods with photos: filter by category and type, open one to edit, add your own. */
export default async function FoodLibraryPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "workouts.manage")) return <AccessDenied what="the food library" />;
  const f = dietFoodFiltersSchema.parse(await searchParams);
  const { foods, countByCategory } = await listFoods(ctx, f);
  const total = Object.values(countByCategory).reduce((a, b) => a + (b ?? 0), 0);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const base = `${gymBase(ctx.gym.slug)}/diet/foods`;
  const href = (over: Record<string, string | undefined>) => {
    const next = { ...f, ...over };
    const qs = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
    return `${base}${qs.size ? `?${qs}` : ""}`;
  };
  const chip = (active: boolean) => cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-foreground bg-foreground text-background" : "hover:border-foreground/30");

  return (
    <>
      <PageHeader title="Food library" description="Foods trainers pick from when building a diet plan. Change any value to suit your gym, or add your own foods with a photo." actions={<FoodDialog gymSlug={ctx.gym.slug} canWrite={canWrite} />} />
      <DietTabs gymSlug={ctx.gym.slug} active="foods" foods={total} />
      <div className="mb-3 flex flex-wrap gap-2" role="navigation" aria-label="Category">
        <Link href={href({ category: undefined })} className={chip(!f.category)} aria-current={!f.category ? "page" : undefined}>
          All <span className="tabular-nums opacity-70">{total}</span>
        </Link>
        {DIET_CATEGORIES.map((c) => (
          <Link key={c} href={href({ category: c })} className={chip(f.category === c)} aria-current={f.category === c ? "page" : undefined}>
            {DIET_CATEGORY_LABELS[c]} <span className="tabular-nums opacity-70">{countByCategory[c] ?? 0}</span>
          </Link>
        ))}
      </div>
      <form className="mb-5 flex flex-wrap items-center gap-2" role="search">
        {f.category && <input type="hidden" name="category" value={f.category} />}
        <Input name="q" defaultValue={f.q ?? ""} placeholder="Search foods" aria-label="Search foods" className="w-56" />
        <NativeSelect name="foodType" defaultValue={f.foodType ?? ""} aria-label="Veg, egg or non-veg" className="w-36">
          <option value="">All types</option>
          {FOOD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FOOD_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" value="1" defaultChecked={!!f.archived} /> Archived only
        </label>
        <Button type="submit" variant="outline">
          Show foods
        </Button>
      </form>
      {foods.length === 0 ? (
        <EmptyState icon={<Salad />} title="No food matches" description={canWrite ? "Add it with Add food, with its own photo." : "Try another search."} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {foods.map((food) => (
            <FoodDialog key={food.id} gymSlug={ctx.gym.slug} canWrite={canWrite} food={{ ...food, builtin: !!food.builtinKey, photoSrc: foodPhotoSrc(ctx.gym.slug, food) }} />
          ))}
        </div>
      )}
      <p className="mt-8 text-xs text-muted-foreground">
        Values are approximate, per portion as written. Built-in photos come from Wikimedia Commons.{" "}
        <Link href={`${base}/credits`} className="underline underline-offset-2 hover:text-foreground">
          Photo credits
        </Link>
      </p>
    </>
  );
}
