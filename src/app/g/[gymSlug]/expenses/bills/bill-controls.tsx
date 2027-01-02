"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDate } from "@/domain/dates";
import { BILL_FREQUENCIES, BILL_FREQUENCY_LABELS, EXPENSE_LIMITS, EXPENSE_METHOD_LABELS, EXPENSE_METHODS, PAID_FROM, PAID_FROM_LABELS, type BillFrequency, type ExpenseMethod, type PaidFrom } from "@/domain/expenses";
import { formatMoney } from "@/domain/money";
import { payBillDueAction, saveBillAction, skipBillDueAction, stopBillAction } from "../actions";

const rupees = (minor: number | null) => (minor === null ? "" : String(minor / 100));
const firstErrors = (fe: Record<string, string[] | undefined> | undefined) => Object.fromEntries(Object.entries(fe ?? {}).map(([k, m]) => [k, m?.[0] ?? ""]));

export type DueForPay = { id: string; name: string; dueOn: string; amountMinor: number | null; paidMinor: number; leftMinor: number | null; method: ExpenseMethod | null };

/** Pay a due in full or in part. A bill whose amount changes asks for this time's amount first. */
export function PayDueButton({ gymSlug, due, today, currency }: { gymSlug: string; due: DueForPay; today: string; currency: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const varies = due.amountMinor === null;
  const [billAmount, setBillAmount] = useState("");
  const [amount, setAmount] = useState(rupees(due.leftMinor));
  const [spentOn, setSpentOn] = useState(today);
  const [method, setMethod] = useState<ExpenseMethod>(due.method ?? "UPI");
  const [paidFrom, setPaidFrom] = useState<PaidFrom>("GYM_BANK");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await payBillDueAction(gymSlug, { dueId: due.id, billAmount: varies ? billAmount : undefined, amount: amount || (varies ? billAmount : ""), spentOn, method, paidFrom });
      if (!r.ok) {
        setErrors(firstErrors(r.fieldErrors));
        return void toast.error(r.error);
      }
      toast.success(r.data.paidInFull ? `${due.name} paid.` : `Part payment saved. The rest of ${due.name} stays on the list.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Pay
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Pay {due.name}</DialogTitle>
              <DialogDescription>
                Due {formatDate(due.dueOn)}.
                {due.paidMinor > 0 && due.leftMinor !== null ? ` ${formatMoney(due.paidMinor, currency)} paid so far, ${formatMoney(due.leftMinor, currency)} left.` : " Pay all of it or a part; the rest stays on the list."}
              </DialogDescription>
            </DialogHeader>
            <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
              {varies && (
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor={`bill-${due.id}`}>This time&apos;s bill (₹)</Label>
                  <Input id={`bill-${due.id}`} inputMode="decimal" value={billAmount} placeholder="4800" onChange={(e) => setBillAmount(e.target.value)} aria-invalid={!!errors.billAmount} />
                  {err("billAmount")}
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor={`amt-${due.id}`}>Paying now (₹)</Label>
                <Input id={`amt-${due.id}`} inputMode="decimal" value={amount} placeholder={varies ? "All of it" : undefined} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amount} />
                {err("amount")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`on-${due.id}`}>Date paid</Label>
                <Input id={`on-${due.id}`} type="date" max={today} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} aria-invalid={!!errors.spentOn} />
                {err("spentOn")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`m-${due.id}`}>Paid with</Label>
                <NativeSelect id={`m-${due.id}`} value={method} onChange={(e) => setMethod(e.target.value as ExpenseMethod)}>
                  {EXPENSE_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {EXPENSE_METHOD_LABELS[m]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`f-${due.id}`}>Money came from</Label>
                <NativeSelect id={`f-${due.id}`} value={paidFrom} onChange={(e) => setPaidFrom(e.target.value as PaidFrom)}>
                  {PAID_FROM.map((x) => (
                    <option key={x} value={x}>
                      {PAID_FROM_LABELS[x]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Not paying this one (shop closed, waived): it leaves the list. Only before anything was paid. */
export function SkipDueButton({ gymSlug, dueId, name }: { gymSlug: string; dueId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="ghost" onClick={open}>
          Skip
        </Button>
      )}
      title={`Skip ${name} this time?`}
      description="Use this when it won't be paid, like a waived month. Nothing is recorded and the next one still comes."
      confirmLabel="Skip it"
      destructive={false}
      onConfirm={async () => {
        const r = await skipBillDueAction(gymSlug, { dueId });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success(`${name} skipped.`);
        router.refresh();
        return true;
      }}
    />
  );
}

export type BillForDialog = {
  id: string;
  name: string;
  categoryId: string;
  vendor: string | null;
  amountMinor: number | null;
  frequency: BillFrequency;
  dueDay: number;
  method: ExpenseMethod | null;
  autoRecord: boolean;
  nextDue: string | null;
};

/** Add a repeating bill, or change one (changes apply from the next due date). */
export function BillDialog({ gymSlug, bill, categories, today }: { gymSlug: string; bill?: BillForDialog; categories: { id: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const initial = () => ({
    name: bill?.name ?? "",
    categoryId: bill?.categoryId ?? "",
    vendor: bill?.vendor ?? "",
    amount: rupees(bill?.amountMinor ?? null),
    frequency: bill?.frequency ?? ("MONTHLY" as BillFrequency),
    firstDueOn: bill?.nextDue ?? today,
    lastDay: bill?.dueDay === 31,
    method: bill?.method ?? "",
    autoRecord: bill?.autoRecord ?? false,
  });
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof ReturnType<typeof initial>>(k: K, value: ReturnType<typeof initial>[K]) => setV((x) => ({ ...x, [k]: value }));
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);
  const id = (f: string) => `${bill?.id ?? "new"}-${f}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveBillAction(gymSlug, { ...v, billId: bill?.id });
      if (!r.ok) {
        setErrors(firstErrors(r.fieldErrors));
        return void toast.error(r.error);
      }
      toast.success(`${v.name.trim()} saved.`);
      setOpen(false);
      setErrors({});
      if (!bill) setV(initial());
      router.refresh();
    });
  };

  return (
    <>
      {bill ? (
        <Button size="icon" variant="ghost" className="size-8" aria-label={`Change ${bill.name}`} onClick={() => setOpen(true)}>
          <Pencil aria-hidden />
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add repeating bill
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{bill ? bill.name : "Add a repeating bill"}</DialogTitle>
              <DialogDescription>{bill ? "Changes apply from the next due date. What's already paid stays as it was." : "Rent, salaries, EB, internet, licences: anything paid again and again. You get a reminder before each one is due."}</DialogDescription>
            </DialogHeader>
            <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("name")}>Name</Label>
                <Input id={id("name")} value={v.name} maxLength={EXPENSE_LIMITS.billName} placeholder="Shop rent" onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
                {err("name")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("cat")}>Category</Label>
                <NativeSelect id={id("cat")} value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} aria-invalid={!!errors.categoryId}>
                  <option value="">Choose a category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                {err("categoryId")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("vendor")}>Paid to (optional)</Label>
                <Input id={id("vendor")} value={v.vendor} maxLength={EXPENSE_LIMITS.vendorName} placeholder="Landlord" onChange={(e) => set("vendor", e.target.value)} aria-invalid={!!errors.vendor} />
                {err("vendor")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("amount")}>Amount (₹)</Label>
                <Input id={id("amount")} inputMode="decimal" value={v.amount} placeholder="Empty if it changes" onChange={(e) => set("amount", e.target.value)} aria-invalid={!!errors.amount} />
                <p className="text-xs text-muted-foreground">Leave empty for bills like EB; you fill it in when you pay.</p>
                {err("amount")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("freq")}>How often</Label>
                <NativeSelect id={id("freq")} value={v.frequency} onChange={(e) => set("frequency", e.target.value as BillFrequency)}>
                  {BILL_FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {BILL_FREQUENCY_LABELS[f]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("first")}>{bill ? "Next due on" : "First due on"}</Label>
                <Input id={id("first")} type="date" value={v.firstDueOn} onChange={(e) => set("firstDueOn", e.target.value)} aria-invalid={!!errors.firstDueOn} />
                {err("firstDueOn")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("method")}>Usually paid with</Label>
                <NativeSelect id={id("method")} value={v.method} onChange={(e) => set("method", e.target.value as ExpenseMethod | "")}>
                  <option value="">Choose when paying</option>
                  {EXPENSE_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {EXPENSE_METHOD_LABELS[m]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="mt-0.5 size-4" checked={v.lastDay} onChange={(e) => set("lastDay", e.target.checked)} />
                <span>Due on the last day of the month (30th, 31st or 28th)</span>
              </label>
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="mt-0.5 size-4" checked={v.autoRecord} onChange={(e) => set("autoRecord", e.target.checked)} />
                <span>
                  Record it as paid by itself on the due day
                  <span className="block text-xs text-muted-foreground">For auto-debits and standing instructions. Needs a fixed amount.</span>
                </span>
              </label>
              {err("autoRecord") && <div className="sm:col-span-2">{err("autoRecord")}</div>}
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save bill
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Stop a bill: no more reminders. What was paid stays. */
export function StopBillButton({ gymSlug, billId, name }: { gymSlug: string; billId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="ghost" onClick={open}>
          Stop
        </Button>
      )}
      title={`Stop ${name}?`}
      description="No more reminders or dues for it. Payments already made stay in your expenses."
      confirmLabel="Stop bill"
      onConfirm={async () => {
        const r = await stopBillAction(gymSlug, { billId });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success(`${name} stopped.`);
        router.refresh();
        return true;
      }}
    />
  );
}
