"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ImagePlus, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DIET_CATEGORIES, DIET_CATEGORY_LABELS, FOOD_TYPES, FOOD_TYPE_LABELS, grams, type DietCategory, type FoodType } from "@/domain/diet";
import { archiveFoodAction, saveFoodAction, uploadFoodPhotoAction } from "../actions";
import { FoodThumb, FoodTypeMark } from "../diet-shared";

export type FoodForDialog = {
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
  builtin: boolean;
  photoSrc: string | null;
  usedIn?: number;
};

type Values = { name: string; category: DietCategory; foodType: FoodType; portion: string; kcal: string; protein: string; carbs: string; fat: string };
const NEW: Values = { name: "", category: "PROTEIN", foodType: "VEG", portion: "", kcal: "", protein: "", carbs: "", fat: "" };
const toValues = (f: FoodForDialog): Values => ({ name: f.name, category: f.category, foodType: f.foodType, portion: f.portion, kcal: String(f.kcal), protein: grams(f.proteinDg), carbs: grams(f.carbsDg), fat: grams(f.fatDg) });

/** A food card in the library (opens the food), or the "Add food" button. */
export function FoodDialog({ gymSlug, food, canWrite }: { gymSlug: string; food?: FoodForDialog; canWrite: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState<Values>(food ? toValues(food) : NEW);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);
  const id = (f: string) => `${food?.id ?? "new"}-${f}`;
  const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((x) => ({ ...x, [k]: value }));
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);
  const readOnly = !canWrite || !!food?.archived;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveFoodAction(gymSlug, { foodId: food?.id, ...v });
      if (!r.ok) {
        setErrors(Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, m]) => [k, m?.[0] ?? ""])));
        return void toast.error(r.error);
      }
      const picked = file.current?.files?.[0];
      if (picked) {
        const fd = new FormData();
        fd.set("foodId", r.data.foodId);
        fd.set("file", picked);
        const up = await uploadFoodPhotoAction(gymSlug, fd);
        if (!up.ok) toast.error(`Saved, but the photo failed: ${up.error}`);
      }
      toast.success(`${v.name.trim()} saved.`);
      setErrors({});
      setOpen(false);
      if (!food) setV(NEW);
      router.refresh();
    });
  };

  const archive = (archived: boolean) =>
    start(async () => {
      const r = await archiveFoodAction(gymSlug, { foodId: food!.id, archived });
      if (!r.ok) return void toast.error(r.error);
      toast.success(archived ? `${food!.name} archived. Plans that use it keep it.` : `${food!.name} is back in the library.`);
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      {food ? (
        <button type="button" onClick={() => setOpen(true)} className="group grid overflow-hidden rounded-[14px] border bg-card text-left transition-colors hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <FoodThumb src={food.photoSrc} name={food.name} className="aspect-[4/3] w-full rounded-none text-2xl" />
          <span className="grid gap-1 p-3">
            <span className="flex items-start justify-between gap-2">
              <span className="font-medium leading-snug">{food.name}</span>
              <FoodTypeMark type={food.foodType} />
            </span>
            <span className="text-xs text-muted-foreground">{food.portion}</span>
            <span className="text-sm tabular-nums">
              {food.kcal} kcal <span className="text-muted-foreground">· {grams(food.proteinDg)} g protein</span>
            </span>
          </span>
        </button>
      ) : (
        <Button onClick={() => setOpen(true)} disabled={!canWrite}>
          <Plus aria-hidden /> Add food
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{food ? food.name : "Add food"}</DialogTitle>
              <DialogDescription>
                {food?.archived
                  ? "Archived. Plans that use it keep it, but it can't be added to new plans."
                  : food?.usedIn
                    ? `Used in ${food.usedIn} ${food.usedIn === 1 ? "plan" : "plans"}. Changes show in those plans too.`
                    : "Values are for one portion. Members see the portion as written, like 2 idli or 1 cup."}
              </DialogDescription>
            </DialogHeader>
            {food && <FoodThumb src={food.photoSrc} name={food.name} className="aspect-[16/9] w-full text-3xl" />}
            <fieldset disabled={readOnly || pending} className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("name")}>Name</Label>
                <Input id={id("name")} value={v.name} maxLength={60} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
                {err("name")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("category")}>Category</Label>
                <NativeSelect id={id("category")} value={v.category} onChange={(e) => set("category", e.target.value as DietCategory)}>
                  {DIET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {DIET_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("type")}>Type</Label>
                <NativeSelect id={id("type")} value={v.foodType} onChange={(e) => set("foodType", e.target.value as FoodType)}>
                  {FOOD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {FOOD_TYPE_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("portion")}>One portion</Label>
                <Input id={id("portion")} value={v.portion} maxLength={60} placeholder="2 idli (120 g)" onChange={(e) => set("portion", e.target.value)} aria-invalid={!!errors.portion} />
                {err("portion")}
              </div>
              {(
                [
                  ["kcal", "Calories", "kcal"],
                  ["protein", "Protein", "g"],
                  ["carbs", "Carbs", "g"],
                  ["fat", "Fat", "g"],
                ] as const
              ).map(([k, label, unit]) => (
                <div key={k} className="grid gap-2">
                  <Label htmlFor={id(k)}>
                    {label} ({unit})
                  </Label>
                  <Input id={id(k)} inputMode="decimal" value={v[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!errors[k]} />
                  {err(k)}
                </div>
              ))}
              {!readOnly && (
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor={id("photo")}>
                    <ImagePlus className="inline size-4" aria-hidden /> {food?.photoSrc ? "Change photo" : "Photo"} (optional, JPEG, PNG or WebP up to 2 MB)
                  </Label>
                  <Input id={id("photo")} ref={file} type="file" accept="image/jpeg,image/png,image/webp" />
                </div>
              )}
            </fieldset>
            <DialogFooter className="gap-2 sm:justify-between">
              <div>
                {food && canWrite && (
                  <Button type="button" variant="ghost" disabled={pending} onClick={() => archive(!food.archived)}>
                    {food.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {food.archived ? "Restore" : "Archive"}
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                  {readOnly ? "Close" : "Cancel"}
                </Button>
                {!readOnly && (
                  <Button type="submit" disabled={pending}>
                    {pending && <Loader2 className="animate-spin" aria-hidden />} Save food
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
