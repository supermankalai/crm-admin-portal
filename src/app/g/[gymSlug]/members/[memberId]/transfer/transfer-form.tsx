"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { MemberPicker, type PickedMember } from "@/components/members/member-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/domain/dates";
import { calculateTax, formatMoney, formatMoneyFigure, parseMajorToMinor } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type TransferMembershipFormValues } from "@/lib/validation/payments";
import { transferMembershipAction } from "../../actions";

type Current = { id: string; planName: string; startDate: string; endDate: string; daysLeft: number; classCredits: number | null; freezeDaysLeft: number | null; maxFreezeDays: number | null };
type Rules = { feeMinor: number; minDaysLeft: number; maxTransfers: number; transfersSoFar: number };
type Method = (typeof PAYMENT_METHODS)[number];

const chip =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-3.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 px-5 py-6 sm:px-7">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Chips<T extends string>({ name, value, onChange, options, legend }: { name: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; legend: string }) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{legend}</legend>
      {options.map(([v, label]) => (
        <label key={v} className={chip}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function TransferForm({
  gymSlug,
  giver,
  current,
  rules,
  today,
  currency,
  taxRateBps,
  canAddMembers,
}: {
  gymSlug: string;
  giver: { id: string; name: string; firstName: string };
  current: Current;
  rules: Rules;
  today: string;
  currency: string;
  taxRateBps: number;
  canAddMembers: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<"member" | "new">("member");
  const [picked, setPicked] = useState<PickedMember | null>(null);
  const [person, setPerson] = useState({ firstName: "", lastName: "", phone: "", whatsappOptIn: false });
  const [feePaidBy, setFeePaidBy] = useState<"giver" | "receiver">("giver");
  const [payNow, setPayNow] = useState<"full" | "partial" | "none">("full");
  const [method, setMethod] = useState<Method>("CASH");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const figure = (v: number) => formatMoneyFigure(v, currency);
  const tax = calculateTax(rules.feeMinor, taxRateBps);
  const feeTotal = rules.feeMinor + tax;
  const receiverName = kind === "member" ? (picked?.name ?? null) : [person.firstName, person.lastName].filter(Boolean).join(" ") || null;
  const receiverFirst = receiverName?.split(" ")[0] ?? "the new person";
  const partMinor = payNow === "partial" ? parseMajorToMinor(amount) : null;

  const submit = () => {
    const next: Record<string, string> = {};
    if (kind === "member" && !picked) next.to = "Pick the member getting the days";
    if (kind === "member" && picked?.id === giver.id) next.to = `Pick someone other than ${giver.firstName}`;
    if (kind === "new") {
      if (!person.firstName.trim()) next.firstName = "Enter a first name";
      if (!person.lastName.trim()) next.lastName = "Enter a last name";
      if (!person.phone.trim()) next.phone = "Enter a mobile number";
    }
    if (!agreed) next.agreed = "Both people need to agree to the transfer";
    setErrors(next);
    if (Object.keys(next).length) return void toast.error(Object.values(next)[0]);

    const values: TransferMembershipFormValues = {
      membershipId: current.id,
      to: kind === "member" ? { kind: "member", memberId: picked!.id } : { kind: "new", ...person },
      feePaidBy,
      payNow: rules.feeMinor > 0 ? payNow : "none",
      amount,
      method,
      reference,
      agreed: true,
    };
    startTransition(async () => {
      const r = await transferMembershipAction(gymSlug, values);
      if (!r.ok) {
        const fieldErrors: Record<string, string> = {};
        for (const [field, messages] of Object.entries(r.fieldErrors ?? {})) if (messages?.[0]) fieldErrors[field.replace(/^to\./, "")] = messages[0];
        setErrors(fieldErrors);
        return void toast.error(r.error);
      }
      toast.success(`${r.data.daysLeft} days transferred to ${r.data.receiverName}.`);
      router.push(`${gymBase(gymSlug)}/members/${r.data.receiverId}?tab=memberships`);
    });
  };

  const err = (k: string) => errors[k] && <p className="text-[13px] text-bad-text">{errors[k]}</p>;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="divide-y rounded-[22px] border bg-card shadow-card">
        <Section title="From">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[16px] bg-muted/50 px-4 py-3.5 text-sm">
            <div className="min-w-0">
              <p className="font-semibold">{giver.name}</p>
              <p className="text-muted-foreground">
                {current.planName}, {formatDate(current.startDate)} to {formatDate(current.endDate)}
              </p>
            </div>
            <div className="ml-auto text-right">
              <p className="type-fig text-xl">{current.daysLeft} days</p>
              <p className="text-xs text-muted-foreground">left, today included</p>
            </div>
          </div>
        </Section>

        <Section title="Who gets it" description="Someone without a membership of their own.">
          <Chips
            name="kind"
            legend="Who gets it"
            value={kind}
            onChange={(v) => {
              setKind(v);
              setErrors({});
            }}
            options={canAddMembers ? ([["member", "A member already here"], ["new", "A new person"]] as const) : ([["member", "A member already here"]] as const)}
          />
          {kind === "member" ? (
            <div className="grid gap-2">
              <MemberPicker gymSlug={gymSlug} value={picked} onChange={setPicked} invalid={!!errors.to} />
              {err("to")}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <Label htmlFor="t-first">First name</Label>
                <Input id="t-first" value={person.firstName} maxLength={60} onChange={(e) => setPerson({ ...person, firstName: e.target.value })} aria-invalid={!!errors.firstName} />
                {err("firstName")}
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="t-last">Last name</Label>
                <Input id="t-last" value={person.lastName} maxLength={60} onChange={(e) => setPerson({ ...person, lastName: e.target.value })} aria-invalid={!!errors.lastName} />
                {err("lastName")}
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="t-phone">Mobile number</Label>
                <Input id="t-phone" type="tel" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} aria-invalid={!!errors.phone} />
                {err("phone")}
              </div>
              <label className="flex items-start gap-2.5 self-end pb-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={person.whatsappOptIn} onChange={(e) => setPerson({ ...person, whatsappOptIn: e.target.checked })} />
                <span>Agreed to WhatsApp messages from the gym</span>
              </label>
            </div>
          )}
        </Section>

        <Section title="What moves">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[16px] border p-4 text-sm">
              <p className="font-semibold">Goes to {receiverFirst}</p>
              <ul className="mt-2 grid gap-1.5 text-muted-foreground">
                <li className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-good-text" aria-hidden />
                  {current.planName}, {formatDate(today)} to {formatDate(current.endDate)}
                </li>
                {current.classCredits !== null && (
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-good-text" aria-hidden />
                    {current.classCredits} classes left
                  </li>
                )}
                {current.freezeDaysLeft !== null && (
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-good-text" aria-hidden />
                    Freeze days left: {current.freezeDaysLeft} of {current.maxFreezeDays}
                  </li>
                )}
              </ul>
            </div>
            <div className="rounded-[16px] border p-4 text-sm">
              <p className="font-semibold">Stays with {giver.firstName}</p>
              <ul className="mt-2 grid gap-1.5 text-muted-foreground">
                <li className="flex gap-2">
                  <X className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Payments, invoices and visits
                </li>
                <li className="flex gap-2">
                  <X className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Any PT package
                </li>
                <li className="flex gap-2">
                  <X className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Gate access ends today. {receiverFirst} adds their own fingerprint.
                </li>
              </ul>
            </div>
          </div>
        </Section>

        {rules.feeMinor > 0 && (
          <Section title="Transfer fee" description={`${figure(rules.feeMinor)} + tax ${figure(tax)}, as its own invoice.`}>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Who pays</p>
              <Chips
                name="feePaidBy"
                legend="Who pays the fee"
                value={feePaidBy}
                onChange={setFeePaidBy}
                options={[
                  ["giver", `${giver.firstName} (giving)`],
                  ["receiver", `${receiverFirst} (getting)`],
                ]}
              />
            </div>
            <Chips
              name="payNow"
              legend="Payment now"
              value={payNow}
              onChange={setPayNow}
              options={[
                ["full", "Paid in full now"],
                ["partial", "Part payment now"],
                ["none", "Invoice only, pay later"],
              ]}
            />
            {payNow !== "none" && (
              <>
                <Chips name="method" legend="Method" value={method} onChange={setMethod} options={PAYMENT_METHODS.map((m) => [m, PAYMENT_METHOD_LABELS[m]] as const)} />
                <div className="grid gap-4 sm:grid-cols-2">
                  {payNow === "partial" && (
                    <div className="grid content-start gap-2">
                      <Label htmlFor="t-amount">Amount received ({currency})</Label>
                      <Input id="t-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amount} />
                      {err("amount")}
                    </div>
                  )}
                  <div className="grid content-start gap-2">
                    <Label htmlFor="t-ref">Reference {method === "TRANSFER" ? "" : "(optional)"}</Label>
                    <Input id="t-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === "TRANSFER" ? "UTR or UPI reference" : ""} aria-invalid={!!errors.reference} />
                    {err("reference")}
                  </div>
                </div>
              </>
            )}
          </Section>
        )}

        <Section title="Agreement">
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} aria-invalid={!!errors.agreed} />
            <span>
              {giver.firstName} and {receiverFirst} both agreed to this transfer.
            </span>
          </label>
          {err("agreed")}
          <p className="text-[13px] text-muted-foreground">
            {current.planName}: at least {rules.minDaysLeft} days must be left, {rules.maxTransfers === 1 ? "one transfer per membership" : `up to ${rules.maxTransfers} transfers per membership`}.
          </p>
        </Section>
      </div>

      <aside aria-label="Summary" className="overflow-hidden rounded-[22px] border bg-card shadow-card lg:sticky lg:top-24">
        <div className="px-6 pt-6">
          <p className="type-label text-muted-foreground">Transferring</p>
          <p className="type-fig mt-2 text-[2.75rem]">{current.daysLeft} days</p>
          <p className="mt-2 flex items-center gap-1.5 truncate text-[13px] font-medium">
            {giver.firstName} <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden /> <span className={cn(!receiverName && "text-muted-foreground")}>{receiverName ?? "no one chosen yet"}</span>
          </p>
        </div>
        <dl className="mt-5 border-t border-dashed px-6 py-4 text-sm">
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-muted-foreground">Transfer fee</dt>
            <dd className="tabular-nums">{formatMoney(rules.feeMinor, currency)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-muted-foreground">Tax ({(taxRateBps / 100).toFixed(2)}%)</dt>
            <dd className="tabular-nums">{formatMoney(tax, currency)}</dd>
          </div>
          <div className="mt-1 flex justify-between gap-3 border-t pt-2 font-semibold">
            <dt>Fee total</dt>
            <dd className="tabular-nums">{formatMoney(feeTotal, currency)}</dd>
          </div>
        </dl>
        <div className="grid gap-3 border-t border-dashed px-6 pt-4 pb-6">
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}{" "}
            {rules.feeMinor === 0 || payNow === "none" ? "Transfer" : `Transfer and take ${figure(payNow === "partial" && partMinor ? partMinor : feeTotal)}`}
          </Button>
        </div>
      </aside>
    </form>
  );
}
