"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, Loader2, Pencil, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoneyFigure } from "@/domain/money";
import { EXTRA_UNITS, OFFER_AUDIENCE_LABELS, OFFER_AUDIENCES, offerPresets, type OfferPresetKey } from "@/domain/offers";
import { planOfferSchema, type PlanOfferFormValues, type PlanOfferInput } from "@/lib/validation/plans";
import { addPresetOfferAction, archivePlanOfferAction, savePlanOfferAction, setPlanOfferActiveAction } from "./actions";

type PlanChoice = { id: string; name: string; priceMinor: number; durationDays: number };
const UNIT_LABELS: Record<(typeof EXTRA_UNITS)[number], string> = { DAYS: "Days", WEEKS: "Weeks", MONTHS: "Months" };

const AUDIENCE_HELP: Record<(typeof OFFER_AUDIENCES)[number], string> = {
  NEW_MEMBERS: "Their first membership here",
  RENEWALS: "Members buying again",
  EXTENDING: "Adding time to a membership they have",
};

export function OfferDialog({ gymSlug, currency, plans, offer }: { gymSlug: string; currency: string; plans: PlanChoice[]; offer?: PlanOfferFormValues & { offerId: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const blank: PlanOfferFormValues = { planId: plans[0]?.id ?? "", name: "", extraCount: 1, extraUnit: "MONTHS", extraPrice: "0", audiences: ["NEW_MEMBERS"], startsOn: "", endsOn: "", isActive: true };
  const form = useForm<PlanOfferFormValues, unknown, PlanOfferInput>({ resolver: zodResolver(planOfferSchema), defaultValues: offer ?? blank });
  const errors = form.formState.errors;
  const audiences = useWatch({ control: form.control, name: "audiences" }) ?? [];
  const key = offer?.offerId ?? "new-offer";
  const msg = (f: keyof PlanOfferFormValues) => (errors[f]?.message ? <p className="text-sm text-destructive">{String(errors[f]?.message)}</p> : null);

  const toggleAudience = (a: (typeof OFFER_AUDIENCES)[number]) =>
    form.setValue("audiences", audiences.includes(a) ? audiences.filter((x) => x !== a) : [...audiences, a], { shouldValidate: form.formState.isSubmitted });

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await savePlanOfferAction(gymSlug, { ...form.getValues(), offerId: offer?.offerId });
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof PlanOfferFormValues, { message: messages[0] });
        }
        return void toast.error(result.error);
      }
      toast.success(`${values.name} saved.`);
      setOpen(false);
      if (!offer) form.reset(blank);
      router.refresh();
    })
  );

  return (
    <>
      {offer ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Edit ${offer.name}`}>
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)} disabled={plans.length === 0}>
          <Plus aria-hidden /> Add offer
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{offer ? `Edit ${offer.name}` : "Add an offer"}</DialogTitle>
              <DialogDescription>Extra time on top of the plan, free or for a little more. Memberships already sold keep what they got.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={`${key}-name`}>Offer name</Label>
                <Input id={`${key}-name`} placeholder="New year join offer" {...form.register("name")} aria-invalid={!!errors.name} />
                {msg("name")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${key}-plan`}>Plan</Label>
                <NativeSelect id={`${key}-plan`} {...form.register("planId")}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {formatMoneyFigure(p.priceMinor, currency)}
                    </option>
                  ))}
                </NativeSelect>
                {msg("planId")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${key}-count`}>Extra time</Label>
                <div className="flex gap-2">
                  <Input id={`${key}-count`} type="number" min={1} className="w-24" {...form.register("extraCount")} aria-invalid={!!errors.extraCount} />
                  <NativeSelect aria-label="Unit" {...form.register("extraUnit")}>
                    {EXTRA_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {msg("extraCount")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${key}-price`}>Extra price ({currency}, before tax)</Label>
                <Input id={`${key}-price`} inputMode="decimal" {...form.register("extraPrice")} aria-invalid={!!errors.extraPrice} />
                <p className="text-xs text-muted-foreground">0 = free.</p>
                {msg("extraPrice")}
              </div>
              <fieldset className="grid gap-2 sm:col-span-2">
                <legend className="mb-1 text-sm font-medium">Who can get it</legend>
                {OFFER_AUDIENCES.map((a) => (
                  <label key={a} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={audiences.includes(a)} onChange={() => toggleAudience(a)} />
                    {OFFER_AUDIENCE_LABELS[a]} <span className="text-xs text-muted-foreground">· {AUDIENCE_HELP[a]}</span>
                  </label>
                ))}
                {msg("audiences")}
              </fieldset>
              <div className="grid gap-2">
                <Label htmlFor={`${key}-from`}>From (optional)</Label>
                <Input id={`${key}-from`} type="date" {...form.register("startsOn")} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${key}-until`}>Until (optional)</Label>
                <Input id={`${key}-until`} type="date" {...form.register("endsOn")} aria-invalid={!!errors.endsOn} />
                {msg("endsOn")}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save offer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One tap adds a ready-made offer to a plan, priced for it. */
export function PresetOffers({ gymSlug, currency, plans }: { gymSlug: string; currency: string; plans: PlanChoice[] }) {
  const router = useRouter();
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const plan = plans.find((p) => p.id === planId);
  if (!plan) return null;
  const add = (key: OfferPresetKey, name: string) =>
    startTransition(async () => {
      const r = await addPresetOfferAction(gymSlug, { planId, preset: key });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${name} added to ${plan.name}.`);
      router.refresh();
    });
  return (
    <div className="rounded-[22px] border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <Sparkles className="size-4 text-brand" aria-hidden /> Ready-made offers
          </h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">What gyms often run. Add one, then edit its name, dates or price.</p>
        </div>
        <NativeSelect aria-label="Plan for the ready-made offer" value={planId} onChange={(e) => setPlanId(e.target.value)} className="w-auto">
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              For {p.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {offerPresets(plan).map((p) => (
          <li key={p.key} className="flex flex-col rounded-2xl border p-4">
            <p className="font-medium">{p.name}</p>
            <p className="mt-1 text-[13px] font-semibold text-brand">
              +{p.extraCount} {p.extraUnit === "DAYS" ? "days" : p.extraUnit === "WEEKS" ? "weeks" : p.extraCount === 1 ? "month" : "months"}{" "}
              {p.extraPriceMinor === 0 ? "free" : `for ${formatMoneyFigure(p.extraPriceMinor, currency)}`}
            </p>
            <p className="mt-1 flex-1 text-xs text-muted-foreground">{p.why}</p>
            <Button variant="outline" size="sm" className="mt-3 self-start" disabled={pending} onClick={() => add(p.key, p.name)}>
              <Plus aria-hidden /> Add
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OfferRowActions({ gymSlug, offerId, name, isActive, editing }: { gymSlug: string; offerId: string; name: string; isActive: boolean; editing: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const toggle = () =>
    startTransition(async () => {
      const r = await setPlanOfferActiveAction(gymSlug, { offerId, isActive: !isActive });
      if (!r.ok) return void toast.error(r.error);
      toast.success(isActive ? `${name} turned off.` : `${name} turned on.`);
      router.refresh();
    });
  return (
    <div className="flex items-center justify-end gap-1">
      <label className="mr-1 flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" role="switch" className="size-4" checked={isActive} onChange={toggle} disabled={pending} aria-label={`${name} on`} />
        On
      </label>
      {editing}
      <ConfirmDialog
        title={`Archive ${name}?`}
        description="It can't be used on new sales any more. Memberships that got it keep their extra time."
        confirmLabel="Archive offer"
        trigger={(open) => (
          <Button variant="ghost" size="sm" className="text-destructive" onClick={open} aria-label={`Archive ${name}`}>
            <Archive aria-hidden />
          </Button>
        )}
        onConfirm={async () => {
          const r = await archivePlanOfferAction(gymSlug, { offerId });
          if (!r.ok) {
            toast.error(r.error);
            return false;
          }
          toast.success(`${name} archived.`);
          router.refresh();
          return true;
        }}
      />
    </div>
  );
}
