"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { parseMajorToMinor } from "@/domain/money";
import { SHOP_CATEGORIES, SHOP_CATEGORY_LABELS, type ShopCategory } from "@/domain/shop";
import { removeProductPhotoAction, saveProductAction, uploadProductPhotoAction } from "../actions";

type Values = { name: string; description: string; category: ShopCategory; price: string; options: string; inStock: boolean; isVisible: boolean };
const NEW: Values = { name: "", description: "", category: "SUPPLEMENTS", price: "", options: "", inStock: true, isVisible: true };

/** Add or edit a product. Options are typed as a comma-separated list ("S, M, L"). */
export function ProductDialog({ gymSlug, currency, product }: { gymSlug: string; currency: string; product?: Values & { productId: string; photoId: string | null } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState<Values>(product ?? NEW);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);
  const id = (f: string) => `${product?.productId ?? "new"}-${f}`;
  const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((x) => ({ ...x, [k]: value }));
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const priceMinor = parseMajorToMinor(v.price);
    if (priceMinor === null || priceMinor < 1) return setErrors({ priceMinor: "Enter a price, for example 499 or 499.50" });
    const options = v.options.split(",").map((o) => o.trim()).filter(Boolean);
    start(async () => {
      const r = await saveProductAction(gymSlug, { productId: product?.productId, name: v.name, description: v.description, category: v.category, priceMinor, options, inStock: v.inStock, isVisible: v.isVisible });
      if (!r.ok) {
        setErrors(Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, m]) => [k, m?.[0] ?? ""])));
        return void toast.error(r.error);
      }
      const picked = file.current?.files?.[0];
      if (picked) {
        const fd = new FormData();
        fd.set("productId", r.data.id);
        fd.set("file", picked);
        const up = await uploadProductPhotoAction(gymSlug, fd);
        if (!up.ok) toast.error(`Saved, but the photo failed: ${up.error}`);
      }
      toast.success(`${v.name.trim()} saved.`);
      setErrors({});
      setOpen(false);
      if (!product) setV(NEW);
      router.refresh();
    });
  };

  const removePhoto = () =>
    start(async () => {
      const r = await removeProductPhotoAction(gymSlug, { productId: product!.productId });
      if (!r.ok) return void toast.error(r.error);
      toast.success("Photo removed.");
      router.refresh();
    });

  return (
    <>
      {product ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Edit ${product.name}`}>
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add product
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{product ? `Edit ${product.name}` : "Add product"}</DialogTitle>
              <DialogDescription>Price changes apply to new orders. Orders already placed keep their price.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("name")}>Name</Label>
                <Input id={id("name")} value={v.name} maxLength={80} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
                {err("name")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("category")}>Category</Label>
                <NativeSelect id={id("category")} value={v.category} onChange={(e) => set("category", e.target.value as ShopCategory)}>
                  {SHOP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {SHOP_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("price")}>Price ({currency})</Label>
                <Input id={id("price")} inputMode="decimal" placeholder="499" value={v.price} onChange={(e) => set("price", e.target.value)} aria-invalid={!!errors.priceMinor} />
                {err("priceMinor")}
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("options")}>Options (optional)</Label>
                <Input id={id("options")} placeholder="S, M, L, XL or Chocolate, Vanilla" value={v.options} onChange={(e) => set("options", e.target.value)} aria-invalid={!!errors.options} />
                <p className="text-xs text-muted-foreground">Separate with commas. Members pick one. Same price for every option.</p>
                {err("options")}
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("description")}>Description (optional)</Label>
                <Textarea id={id("description")} value={v.description} maxLength={500} onChange={(e) => set("description", e.target.value)} />
                {err("description")}
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("photo")}>
                  <ImagePlus className="inline size-4" aria-hidden /> Photo (optional, JPEG, PNG or WebP up to 2 MB)
                </Label>
                <Input id={id("photo")} ref={file} type="file" accept="image/jpeg,image/png,image/webp" />
                {product?.photoId && (
                  <Button type="button" variant="ghost" size="sm" className="justify-self-start text-destructive" disabled={pending} onClick={removePhoto}>
                    <Trash2 aria-hidden /> Remove current photo
                  </Button>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={v.inStock} onChange={(e) => set("inStock", e.target.checked)} /> In stock
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={v.isVisible} onChange={(e) => set("isVisible", e.target.checked)} /> Visible to members
              </label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save product
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
