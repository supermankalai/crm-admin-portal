"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { EXPENSE_LIMITS, EXPENSE_METHOD_LABELS, EXPENSE_METHODS, PAID_FROM, PAID_FROM_LABELS, RECEIPT_REQUIRED_OVER_MINOR, type ExpenseMethod, type PaidFrom } from "@/domain/expenses";
import { formatMoney, parseMajorToMinor } from "@/domain/money";
import { cn } from "@/lib/utils";
import { deleteExpenseAction, saveExpenseAction } from "./actions";

export type ExpenseFormValues = {
  amount: string;
  spentOn: string;
  categoryId: string;
  vendor: string;
  title: string;
  method: ExpenseMethod;
  paidFrom: PaidFrom;
  locationId: string;
  gst: string;
  billNumber: string;
};

export type ExpenseFormProps = {
  gymSlug: string;
  base: string;
  currency: string;
  today: string;
  categories: { id: string; name: string; countsAs: string }[];
  vendors: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  /** Over this, front desk's expense waits for the owner (null: this user never needs approval). */
  approvalOverMinor: number | null;
  receiptRequired: boolean;
  initial: ExpenseFormValues;
  /** Editing: the expense and what this user may do with it. */
  existing?: { id: string; receipt: { id: string; pdf: boolean } | null; canDelete: boolean; deleteLabel: string };
};

/** Add expense / change an expense: amount first, then what it was for, how it was paid, and the bill photo. */
export function ExpenseForm(p: ExpenseFormProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(p.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [repeat, setRepeat] = useState<string | null>(null);
  const [allowRepeat, setAllowRepeat] = useState(false);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [more, setMore] = useState(!!(p.initial.gst || p.initial.billNumber || p.initial.paidFrom !== "GYM_BANK"));
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof ExpenseFormValues>(k: K, value: ExpenseFormValues[K]) => {
    setV((x) => ({ ...x, [k]: value }));
    setRepeat(null);
    setAllowRepeat(false);
  };
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);

  const minor = parseMajorToMinor(v.amount.trim());
  const needsApproval = p.approvalOverMinor !== null && minor !== null && minor > p.approvalOverMinor;
  const photoNeeded = p.receiptRequired && minor !== null && minor > RECEIPT_REQUIRED_OVER_MINOR;
  const list = `${p.base}/expenses`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const fd = new FormData();
      for (const [k, val] of Object.entries(v)) fd.set(k, val);
      if (p.existing) fd.set("expenseId", p.existing.id);
      if (allowRepeat) fd.set("allowRepeat", "on");
      if (removeReceipt) fd.set("removeReceipt", "on");
      const picked = file.current?.files?.[0];
      if (picked) {
        if (picked.size > EXPENSE_LIMITS.receiptBytes) return void setErrors({ receipt: "The photo is over 5 MB. Take it again at a smaller size." });
        fd.set("file", picked);
      }
      const r = await saveExpenseAction(p.gymSlug, fd);
      if (!r.ok) {
        const fe = r.fieldErrors ?? {};
        if (fe.allowRepeat) setRepeat(fe.allowRepeat[0] ?? "This looks like one already saved.");
        setErrors(Object.fromEntries(Object.entries(fe).filter(([k]) => k !== "allowRepeat").map(([k, m]) => [k, m?.[0] ?? ""])));
        if (!fe.allowRepeat) toast.error(r.error);
        return;
      }
      toast.success(needsApproval ? "Sent to the owner for approval." : p.existing ? "Expense saved." : "Expense added.");
      router.push(list);
      router.refresh();
    });
  };

  const remove = async () => {
    const r = await deleteExpenseAction(p.gymSlug, { expenseId: p.existing!.id });
    if (!r.ok) {
      toast.error(r.error);
      return false;
    }
    toast.success("Expense deleted.");
    router.push(list);
    router.refresh();
    return true;
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <fieldset disabled={pending} className="grid gap-5 rounded-[22px] border bg-card p-5 shadow-card sm:grid-cols-2 sm:p-6">
        <div className="grid gap-2">
          <Label htmlFor="amount">Amount (₹)</Label>
          <Input id="amount" inputMode="decimal" autoFocus={!p.existing} value={v.amount} placeholder="2500" className="h-12 text-2xl font-semibold tabular-nums" onChange={(e) => set("amount", e.target.value)} aria-invalid={!!errors.amount} />
          {err("amount")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="spentOn">Date paid</Label>
          <Input id="spentOn" type="date" max={p.today} value={v.spentOn} className="h-12" onChange={(e) => set("spentOn", e.target.value)} aria-invalid={!!errors.spentOn} />
          {err("spentOn")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="categoryId">Category</Label>
          <NativeSelect id="categoryId" value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} aria-invalid={!!errors.categoryId}>
            <option value="">Choose a category</option>
            {p.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.countsAs === "BIG_PURCHASE" ? " (big purchase)" : ""}
              </option>
            ))}
          </NativeSelect>
          {err("categoryId")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="vendor">Paid to (optional)</Label>
          <Input id="vendor" list="expense-vendors" value={v.vendor} maxLength={EXPENSE_LIMITS.vendorName} placeholder="Landlord, TNEB, Sri Murugan Repairs" onChange={(e) => set("vendor", e.target.value)} aria-invalid={!!errors.vendor} />
          <datalist id="expense-vendors">
            {p.vendors.map((x) => (
              <option key={x.id} value={x.name} />
            ))}
          </datalist>
          {err("vendor")}
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="title">What for (optional)</Label>
          <Input id="title" value={v.title} maxLength={EXPENSE_LIMITS.title} placeholder="Treadmill belt repair" onChange={(e) => set("title", e.target.value)} aria-invalid={!!errors.title} />
          {err("title")}
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <span className="text-sm font-medium" id="method-label">
            Paid with
          </span>
          <div role="radiogroup" aria-labelledby="method-label" className="flex flex-wrap gap-2">
            {EXPENSE_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={v.method === m}
                onClick={() => set("method", m)}
                className={cn("rounded-full border px-4 py-2 text-sm transition-colors", v.method === m ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-foreground/30")}
              >
                {EXPENSE_METHOD_LABELS[m]}
              </button>
            ))}
          </div>
          {err("method")}
        </div>
        {p.locations.length > 0 && (
          <div className="grid gap-2">
            <Label htmlFor="locationId">Location</Label>
            <NativeSelect id="locationId" value={v.locationId} onChange={(e) => set("locationId", e.target.value)}>
              <option value="">Whole gym</option>
              {p.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}

        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="receipt">
            Bill photo {photoNeeded ? "(needed over ₹500)" : "(optional)"}
          </Label>
          {p.existing?.receipt && !removeReceipt && (
            <p className="flex flex-wrap items-center gap-3 text-sm">
              <a href={`/api/g/${p.gymSlug}/files/${p.existing.receipt.id}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                See the current {p.existing.receipt.pdf ? "PDF" : "photo"}
              </a>
              <button type="button" className="text-muted-foreground underline underline-offset-2" onClick={() => setRemoveReceipt(true)}>
                Remove it
              </button>
            </p>
          )}
          <Input id="receipt" ref={file} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-invalid={!!errors.receipt} />
          <p className="text-xs text-muted-foreground">JPEG, PNG, WebP or PDF, up to 5 MB.{p.existing?.receipt ? " A new one replaces the current one." : ""}</p>
          {err("receipt")}
        </div>

        <div className="sm:col-span-2">
          <button type="button" className="text-sm font-medium underline underline-offset-2" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? "Fewer details" : "More details: GST, bill no., where the money came from"}
          </button>
        </div>
        {more && (
          <>
            <div className="grid gap-2">
              <Label htmlFor="gst">GST in this amount (₹, optional)</Label>
              <Input id="gst" inputMode="decimal" value={v.gst} onChange={(e) => set("gst", e.target.value)} aria-invalid={!!errors.gst} />
              {err("gst")}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="billNumber">Bill no. (optional)</Label>
              <Input id="billNumber" value={v.billNumber} maxLength={EXPENSE_LIMITS.billNumber} onChange={(e) => set("billNumber", e.target.value)} aria-invalid={!!errors.billNumber} />
              {err("billNumber")}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="paidFrom">Money came from</Label>
              <NativeSelect id="paidFrom" value={v.paidFrom} onChange={(e) => set("paidFrom", e.target.value as PaidFrom)}>
                {PAID_FROM.map((x) => (
                  <option key={x} value={x}>
                    {PAID_FROM_LABELS[x]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </>
        )}
      </fieldset>

      {repeat && (
        <div role="alert" className="flex gap-3 rounded-[16px] border border-warn/40 bg-warn/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn-text" aria-hidden />
          <div className="grid gap-2">
            <p>{repeat}</p>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={allowRepeat} onChange={(e) => setAllowRepeat(e.target.checked)} className="size-4" />
              It&apos;s a different bill, save it anyway
            </label>
          </div>
        </div>
      )}

      {needsApproval && (
        <p className="rounded-[16px] border bg-muted/50 p-4 text-sm">
          Over {formatMoney(p.approvalOverMinor!, p.currency)}, the owner approves first. It counts once they do.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {p.existing?.canDelete && (
            <ConfirmDialog
              trigger={(open) => (
                <Button type="button" variant="ghost" disabled={pending} onClick={open}>
                  <Trash2 aria-hidden /> {p.existing!.deleteLabel}
                </Button>
              )}
              title={`${p.existing.deleteLabel}?`}
              description="It's removed from the list, totals and profit. The bill photo goes too."
              confirmLabel={p.existing.deleteLabel}
              onConfirm={remove}
            />
          )}
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href={list}>Cancel</Link>
          </Button>
          <Button type="submit" disabled={pending || (!!repeat && !allowRepeat)}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {needsApproval ? "Send for approval" : p.existing ? "Save changes" : "Save expense"}
          </Button>
        </div>
      </div>
    </form>
  );
}
