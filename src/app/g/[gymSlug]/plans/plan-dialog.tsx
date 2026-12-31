"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { discountLimitMinor } from "@/domain/billing";
import { formatMoneyFigure, parseMajorToMinor } from "@/domain/money";
import { DEFAULT_DURATION, membershipPlanSchema, PLAN_TYPES, type MembershipPlanFormValues, type MembershipPlanInput } from "@/lib/validation/plans";
import { saveMembershipPlanAction } from "./actions";

const TYPE_LABELS: Record<(typeof PLAN_TYPES)[number], string> = { MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly", CLASS_PACK: "Class pack" };

const NEW_PLAN: MembershipPlanFormValues = {
  name: "",
  description: "",
  type: "MONTHLY",
  price: "",
  durationDays: 30,
  classCredits: "",
  allowFreeze: false,
  maxFreezeDays: 0,
  cancellationNoticeDays: 0,
  cancellationFee: "0",
  isActive: true,
  sellOnline: false,
  maxDiscountPct: 0,
  allowUpgrade: true,
  allowTransfer: false,
  transferFee: "0",
  transferMinDaysLeft: 30,
  maxTransfers: 1,
};

export function PlanDialog({ gymSlug, currency, plan, online = false }: { gymSlug: string; currency: string; plan?: MembershipPlanFormValues & { planId: string }; online?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<MembershipPlanFormValues, unknown, MembershipPlanInput>({ resolver: zodResolver(membershipPlanSchema), defaultValues: plan ?? NEW_PLAN });
  const errors = form.formState.errors;
  const type = useWatch({ control: form.control, name: "type" });
  const allowFreeze = useWatch({ control: form.control, name: "allowFreeze" });
  const allowTransfer = useWatch({ control: form.control, name: "allowTransfer" });
  const price = useWatch({ control: form.control, name: "price" });
  const maxDiscountPct = useWatch({ control: form.control, name: "maxDiscountPct" });
  const discountHelp = discountHelpText(price, maxDiscountPct, currency);
  const id = (f: string) => `${plan?.planId ?? "new"}-${f}`;

  const msg = (f: keyof MembershipPlanFormValues) => {
    const message = errors[f]?.message;
    return message ? <p className="text-sm text-destructive">{message}</p> : null;
  };

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveMembershipPlanAction(gymSlug, { ...form.getValues(), planId: plan?.planId });
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof MembershipPlanFormValues, { message: messages[0] });
        }
        return void toast.error(result.error);
      }
      toast.success(`${values.name} saved.`);
      setOpen(false);
      if (!plan) form.reset(NEW_PLAN);
      router.refresh();
    })
  );

  return (
    <>
      {plan ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Edit ${plan.name}`}>
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus aria-hidden /> New plan
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{plan ? `Edit ${plan.name}` : "New membership plan"}</DialogTitle>
              <DialogDescription>Price changes apply to new sales only — existing memberships keep the price they were sold at.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor={id("name")}>Name</Label>
                <Input id={id("name")} {...form.register("name")} aria-invalid={!!errors.name} />
                {msg("name")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("type")}>Type</Label>
                <NativeSelect
                  id={id("type")}
                  {...form.register("type", {
                    onChange: (e) => form.setValue("durationDays", DEFAULT_DURATION[e.target.value as keyof typeof DEFAULT_DURATION]),
                  })}
                >
                  {PLAN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("price")}>Price ({currency})</Label>
                <Input id={id("price")} inputMode="decimal" placeholder="2500" {...form.register("price")} aria-invalid={!!errors.price} />
                {msg("price")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("durationDays")}>{type === "CLASS_PACK" ? "Valid for (days)" : "Duration (days)"}</Label>
                <Input id={id("durationDays")} type="number" min={1} {...form.register("durationDays")} aria-invalid={!!errors.durationDays} />
                {msg("durationDays")}
              </div>
              {type === "CLASS_PACK" && (
                <div className="grid gap-2">
                  <Label htmlFor={id("classCredits")}>Number of classes</Label>
                  <Input id={id("classCredits")} type="number" min={1} {...form.register("classCredits")} aria-invalid={!!errors.classCredits} />
                  {msg("classCredits")}
                </div>
              )}
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id("description")}>Description</Label>
                <Textarea id={id("description")} rows={2} {...form.register("description")} />
              </div>
            </div>

            <fieldset className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
              <legend className="px-1 text-sm font-medium">Freezing</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" {...form.register("allowFreeze")} /> Members may freeze this membership
              </label>
              {allowFreeze && (
                <div className="grid gap-2">
                  <Label htmlFor={id("maxFreezeDays")}>Maximum freeze days per membership</Label>
                  <Input id={id("maxFreezeDays")} type="number" min={1} {...form.register("maxFreezeDays")} aria-invalid={!!errors.maxFreezeDays} />
                  {msg("maxFreezeDays")}
                </div>
              )}
            </fieldset>

            <fieldset className="grid gap-2 rounded-lg border p-4">
              <legend className="px-1 text-sm font-medium">Discount</legend>
              <Label htmlFor={id("maxDiscountPct")}>Most discount front desk and trainers can give</Label>
              <div className="flex items-center gap-2">
                <Input id={id("maxDiscountPct")} type="number" min={0} max={100} step={1} className="w-24" {...form.register("maxDiscountPct")} aria-invalid={!!errors.maxDiscountPct} aria-describedby={id("maxDiscountPct-help")} />
                <span className="text-sm text-muted-foreground">% of the price</span>
              </div>
              {msg("maxDiscountPct")}
              <p id={id("maxDiscountPct-help")} className="text-xs text-muted-foreground">
                {discountHelp} Owners and managers can give more. Every discounted sale is recorded with who gave it.
              </p>
            </fieldset>

            <fieldset className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <legend className="px-1 text-sm font-medium">Upgrades and transfers</legend>
              <div className="grid gap-1 sm:col-span-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" {...form.register("allowUpgrade")} /> Members can upgrade from this plan
                </label>
                <p className="pl-6 text-xs text-muted-foreground">To a plan that costs more, starting today. The days not used yet come off the price.</p>
              </div>
              <div className="grid gap-1 sm:col-span-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" {...form.register("allowTransfer")} /> Allow transfer to another person
                </label>
                <p className="pl-6 text-xs text-muted-foreground">The days left go to someone without a membership, ending on the same day.</p>
              </div>
              {allowTransfer && (
                <>
                  <div className="grid content-start gap-2">
                    <Label htmlFor={id("transferFee")}>Transfer fee ({currency}, before tax)</Label>
                    <Input id={id("transferFee")} inputMode="decimal" {...form.register("transferFee")} aria-invalid={!!errors.transferFee} />
                    {msg("transferFee")}
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor={id("transferMinDaysLeft")}>Days that must be left</Label>
                    <Input id={id("transferMinDaysLeft")} type="number" min={0} {...form.register("transferMinDaysLeft")} aria-invalid={!!errors.transferMinDaysLeft} />
                    {msg("transferMinDaysLeft")}
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor={id("maxTransfers")}>Transfers per membership</Label>
                    <Input id={id("maxTransfers")} type="number" min={1} max={10} {...form.register("maxTransfers")} aria-invalid={!!errors.maxTransfers} />
                    {msg("maxTransfers")}
                  </div>
                </>
              )}
            </fieldset>

            <fieldset className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
              <legend className="px-1 text-sm font-medium">Cancellation</legend>
              <div className="grid gap-2">
                <Label htmlFor={id("cancellationNoticeDays")}>Notice period (days)</Label>
                <Input id={id("cancellationNoticeDays")} type="number" min={0} {...form.register("cancellationNoticeDays")} />
                <p className="text-xs text-muted-foreground">0 = access ends the day it is cancelled.</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("cancellationFee")}>Cancellation fee ({currency})</Label>
                <Input id={id("cancellationFee")} inputMode="decimal" {...form.register("cancellationFee")} aria-invalid={!!errors.cancellationFee} />
                {msg("cancellationFee")}
              </div>
            </fieldset>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register("isActive")} /> Available for new sales
            </label>
            {online && (
              <div className="grid gap-1">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" {...form.register("sellOnline")} aria-describedby={id("sellOnline-hint")} /> Sell online
                </label>
                <p id={id("sellOnline-hint")} className="text-xs text-muted-foreground">
                  Members can buy this plan in the app and pay with Razorpay.
                </p>
                {msg("sellOnline")}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save plan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** "On ₹2,500, front desk and trainers can take up to ₹250 off." Live as the price and limit change. */
function discountHelpText(price: unknown, pct: unknown, currency: string): string {
  const n = Number(pct);
  if (!Number.isInteger(n) || n <= 0 || n > 100) return "0 means front desk and trainers can't give a discount on this plan.";
  const priceMinor = parseMajorToMinor(String(price ?? ""));
  if (priceMinor === null || priceMinor <= 0) return `Front desk and trainers can take up to ${n}% off.`;
  return `On ${formatMoneyFigure(priceMinor, currency)}, front desk and trainers can take up to ${formatMoneyFigure(discountLimitMinor(priceMinor, n), currency)} off.`;
}
