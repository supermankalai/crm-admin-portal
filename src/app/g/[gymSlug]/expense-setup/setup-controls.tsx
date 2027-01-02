"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EyeOff, Eye, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { COUNTS_AS, COUNTS_AS_LABELS, EXPENSE_LIMITS, RECEIPT_REQUIRED_OVER_MINOR, type CountsAs } from "@/domain/expenses";
import { formatMoney } from "@/domain/money";
import { archiveExpenseVendorAction, hideExpenseCategoryAction, saveExpenseCategoryAction, saveExpenseRulesAction, saveExpenseVendorAction } from "../expenses/actions";

const rupees = (minor: number | null) => (minor === null ? "" : String(minor / 100));
const firstErrors = (fe: Record<string, string[] | undefined> | undefined) => Object.fromEntries(Object.entries(fe ?? {}).map(([k, m]) => [k, m?.[0] ?? ""]));

type Rules = { deskLimitMinor: number; budgetAlerts: boolean; billReminders: boolean; warnRepeats: boolean; receiptRequired: boolean };

function Switch({ id, checked, onChange, title, hint }: { id: string; checked: boolean; onChange: (v: boolean) => void; title: string; hint: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-4 py-3">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0" />
    </label>
  );
}

/** The rules: front desk's limit and the four switches. */
export function RulesForm({ gymSlug, rules, currency, readOnly }: { gymSlug: string; rules: Rules; currency: string; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [deskLimit, setDeskLimit] = useState(rupees(rules.deskLimitMinor));
  const [v, setV] = useState({ budgetAlerts: rules.budgetAlerts, billReminders: rules.billReminders, warnRepeats: rules.warnRepeats, receiptRequired: rules.receiptRequired });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (val: boolean) => setV((x) => ({ ...x, [k]: val }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveExpenseRulesAction(gymSlug, { deskLimit, ...v });
      if (!r.ok) {
        setError(r.fieldErrors?.deskLimit?.[0] ?? r.error);
        return void toast.error(r.error);
      }
      setError(null);
      toast.success("Rules saved.");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={readOnly || pending} className="grid gap-1">
        <div className="grid gap-2 pb-3">
          <Label htmlFor="deskLimit">Front desk can add up to (₹)</Label>
          <Input id="deskLimit" inputMode="decimal" value={deskLimit} className="max-w-40" onChange={(e) => setDeskLimit(e.target.value)} aria-invalid={!!error} />
          <p className="text-xs text-muted-foreground">More than this waits for your approval. 0: everything front desk adds waits.</p>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="divide-y border-t">
          <Switch id="budgetAlerts" checked={v.budgetAlerts} onChange={set("budgetAlerts")} title="Budget alerts" hint="Tell owners when a category reaches 80% and 100% of its monthly budget." />
          <Switch id="billReminders" checked={v.billReminders} onChange={set("billReminders")} title="Bill reminders" hint="Remind owners 3 days before a repeating bill is due, and on the day." />
          <Switch id="warnRepeats" checked={v.warnRepeats} onChange={set("warnRepeats")} title="Warn about repeats" hint="Same amount, same date and same vendor already saved? Ask before saving it again." />
          <Switch id="receiptRequired" checked={v.receiptRequired} onChange={set("receiptRequired")} title="Bill photo needed" hint={`Expenses over ${formatMoney(RECEIPT_REQUIRED_OVER_MINOR, currency)} can't be saved without a photo of the bill.`} />
        </div>
        {!readOnly && (
          <div className="pt-3">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Save rules
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

export type CategoryRow = { id: string; name: string; countsAs: CountsAs; budgetMinor: number | null; hidden: boolean };

/** Add a category, or rename it, set its budget and how it counts. */
export function CategoryDialog({ gymSlug, category }: { gymSlug: string; category?: CategoryRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState({ name: category?.name ?? "", countsAs: category?.countsAs ?? ("RUNNING" as CountsAs), budget: rupees(category?.budgetMinor ?? null) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const id = (f: string) => `${category?.id ?? "new"}-cat-${f}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveExpenseCategoryAction(gymSlug, { ...v, categoryId: category?.id });
      if (!r.ok) {
        setErrors(firstErrors(r.fieldErrors));
        return void toast.error(r.error);
      }
      toast.success(`${v.name.trim()} saved.`);
      setOpen(false);
      setErrors({});
      if (!category) setV({ name: "", countsAs: "RUNNING", budget: "" });
      router.refresh();
    });
  };

  return (
    <>
      {category ? (
        <Button size="icon" variant="ghost" className="size-8" aria-label={`Change ${category.name}`} onClick={() => setOpen(true)}>
          <Pencil aria-hidden />
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add category
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{category ? category.name : "Add a category"}</DialogTitle>
              <DialogDescription>A big purchase (like new equipment) is shown apart and kept out of budgets and cost per member.</DialogDescription>
            </DialogHeader>
            <fieldset disabled={pending} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor={id("name")}>Name</Label>
                <Input id={id("name")} value={v.name} maxLength={EXPENSE_LIMITS.categoryName} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} aria-invalid={!!errors.name} />
                {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("counts")}>Counts as</Label>
                <NativeSelect id={id("counts")} value={v.countsAs} onChange={(e) => setV((x) => ({ ...x, countsAs: e.target.value as CountsAs }))}>
                  {COUNTS_AS.map((c) => (
                    <option key={c} value={c}>
                      {COUNTS_AS_LABELS[c]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("budget")}>Monthly budget (₹, optional)</Label>
                <Input id={id("budget")} inputMode="decimal" value={v.budget} onChange={(e) => setV((x) => ({ ...x, budget: e.target.value }))} aria-invalid={!!errors.budget} />
                {errors.budget && <p className="text-sm text-destructive">{errors.budget}</p>}
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save category
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function HideCategoryButton({ gymSlug, category }: { gymSlug: string; category: CategoryRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      const r = await hideExpenseCategoryAction(gymSlug, { categoryId: category.id, hidden: !category.hidden });
      if (!r.ok) return void toast.error(r.error);
      toast.success(category.hidden ? `${category.name} is back in the list.` : `${category.name} hidden. Past expenses keep it.`);
      router.refresh();
    });
  return (
    <Button size="icon" variant="ghost" className="size-8" disabled={pending} aria-label={category.hidden ? `Show ${category.name}` : `Hide ${category.name}`} onClick={toggle}>
      {category.hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
    </Button>
  );
}

export type VendorRow = { id: string; name: string; phone: string | null; gstin: string | null; note: string | null };

export function VendorDialog({ gymSlug, vendor }: { gymSlug: string; vendor?: VendorRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const blank = { name: vendor?.name ?? "", phone: vendor?.phone ?? "", gstin: vendor?.gstin ?? "", note: vendor?.note ?? "" };
  const [v, setV] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const id = (f: string) => `${vendor?.id ?? "new"}-vendor-${f}`;
  const field = (k: keyof typeof v, label: string, max: number, placeholder?: string) => (
    <div className="grid gap-2">
      <Label htmlFor={id(k)}>{label}</Label>
      <Input id={id(k)} value={v[k]} maxLength={max} placeholder={placeholder} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} aria-invalid={!!errors[k]} />
      {errors[k] && <p className="text-sm text-destructive">{errors[k]}</p>}
    </div>
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveExpenseVendorAction(gymSlug, { ...v, vendorId: vendor?.id });
      if (!r.ok) {
        setErrors(firstErrors(r.fieldErrors));
        return void toast.error(r.error);
      }
      toast.success(`${v.name.trim()} saved.`);
      setOpen(false);
      setErrors({});
      if (!vendor) setV({ name: "", phone: "", gstin: "", note: "" });
      router.refresh();
    });
  };

  return (
    <>
      {vendor ? (
        <Button size="icon" variant="ghost" className="size-8" aria-label={`Change ${vendor.name}`} onClick={() => setOpen(true)}>
          <Pencil aria-hidden />
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add vendor
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{vendor ? vendor.name : "Add a vendor"}</DialogTitle>
              <DialogDescription>Vendors are also added by themselves when someone types a new name in &ldquo;Paid to&rdquo;.</DialogDescription>
            </DialogHeader>
            <fieldset disabled={pending} className="grid gap-4">
              {field("name", "Name", EXPENSE_LIMITS.vendorName)}
              {field("phone", "Phone (optional)", 20)}
              {field("gstin", "GSTIN (optional)", 15, "33ABCDE1234F1Z5")}
              {field("note", "Note (optional)", EXPENSE_LIMITS.vendorNote)}
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save vendor
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RemoveVendorButton({ gymSlug, vendor }: { gymSlug: string; vendor: { id: string; name: string } }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="ghost" onClick={open}>
          Remove
        </Button>
      )}
      title={`Remove ${vendor.name}?`}
      description="It leaves the list and the Paid to suggestions. Past expenses keep the name."
      confirmLabel="Remove vendor"
      onConfirm={async () => {
        const r = await archiveExpenseVendorAction(gymSlug, { vendorId: vendor.id });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success(`${vendor.name} removed.`);
        router.refresh();
        return true;
      }}
    />
  );
}
