"use client";

import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Loader2, MailCheck, Send } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/domain/money";
import { slugify } from "@/domain/slug";
import { cn } from "@/lib/utils";
import { gymDetailsSchema, HEARD_FROM, MEMBERS_RANGES, planChoiceSchema, requesterSchema, SUPPORTED_CURRENCIES } from "@/lib/validation/signup";
import { requestTrialAction, resendConfirmationAction } from "./actions";

type Plan = {
  code: string;
  name: string;
  description: string;
  priceMonthlyMinor: number;
  currency: string;
  maxMembers: number;
  maxStaff: number;
  maxLocations: number;
  featureReports: boolean;
  featureCsvExport: boolean;
  featureClassBookings: boolean;
  featureMobileApp: boolean;
  featureMemberApp: boolean;
  featureLiveSessions: boolean;
  featureBiometricDevices: boolean;
};

type StepKey = "gym" | "owner" | "plan";
type GymValues = z.input<typeof gymDetailsSchema>;
type OwnerValues = z.input<typeof requesterSchema>;
type PlanValues = z.input<typeof planChoiceSchema>;
type Sent = { email: string; requestId: string; needsConfirmation: boolean };

const STEPS: { key: StepKey; label: string }[] = [
  { key: "gym", label: "Your gym" },
  { key: "owner", label: "Your details" },
  { key: "plan", label: "Choose a plan" },
];
const GYM_FIELDS = new Set(["gymName", "slug", "timezone", "currency", "city", "membersRange", "locations"]);
const OWNER_FIELDS = new Set(["ownerName", "email", "phone"]);

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

/**
 * Asking for a free trial: gym → contact details → plan. Nothing is created yet. A signed-out
 * requester confirms their email first; then the request goes to the platform team, who approve
 * it and email a link to finish setting up.
 */
export function SignupWizard({ plans, timezones, signedInAs }: { plans: Plan[]; timezones: string[]; signedInAs: { name: string; email: string } | null }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [gym, setGym] = useState<GymValues | null>(null);
  const [owner, setOwner] = useState<OwnerValues | null>(null);
  const [slugEdited, setSlugEdited] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [pending, startTransition] = useTransition();
  const step = STEPS[stepIndex].key;

  const gymForm = useForm<GymValues, unknown, z.output<typeof gymDetailsSchema>>({
    resolver: zodResolver(gymDetailsSchema),
    defaultValues: { gymName: "", slug: "", timezone: "Asia/Kolkata", currency: "INR", city: "", membersRange: "100-300", locations: 1 },
  });
  // Signed in: the account's email is shown, read-only (the server uses the account's email).
  const ownerForm = useForm<OwnerValues, unknown, z.output<typeof requesterSchema>>({
    resolver: zodResolver(requesterSchema),
    defaultValues: { ownerName: signedInAs?.name ?? "", email: signedInAs?.email ?? "", phone: "" },
  });
  const planForm = useForm<PlanValues, unknown, z.output<typeof planChoiceSchema>>({
    resolver: zodResolver(planChoiceSchema),
    defaultValues: { planCode: plans[1]?.code ?? plans[0]?.code ?? "", heardFrom: "", message: "" },
  });
  const selectedPlan = useWatch({ control: planForm.control, name: "planCode" });

  const next = () => setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  const back = () => setStepIndex((i) => Math.max(i - 1, 0));

  const submit = () => {
    if (!gym || !owner) return;
    startTransition(async () => {
      const result = await requestTrialAction({ ...gym, ...owner, ...planForm.getValues() });
      if (result.ok) return setSent(result.data);
      const fieldErrors = result.fieldErrors ?? {};
      const fields = Object.keys(fieldErrors);
      for (const field of fields) {
        const message = fieldErrors[field]?.[0];
        if (!message) continue;
        if (GYM_FIELDS.has(field)) gymForm.setError(field as keyof GymValues, { message });
        else if (OWNER_FIELDS.has(field)) ownerForm.setError(field as keyof OwnerValues, { message });
        else planForm.setError("planCode", { message });
      }
      if (fields.some((f) => GYM_FIELDS.has(f))) setStepIndex(0);
      else if (fields.some((f) => OWNER_FIELDS.has(f))) setStepIndex(1);
      toast.error(result.error);
    });
  };

  if (sent) return <RequestSent sent={sent} gymName={gym?.gymName ?? "your gym"} />;

  const ge = gymForm.formState.errors;
  const oe = ownerForm.formState.errors;
  return (
    <div className="grid gap-6">
      <ol className="grid grid-cols-3 gap-2 text-sm" aria-label="Request progress">
        {STEPS.map((s, i) => (
          <li
            key={s.key}
            aria-current={i === stepIndex ? "step" : undefined}
            className={cn("flex items-center gap-2 rounded-lg border px-3 py-2", i === stepIndex && "border-primary bg-primary/5 font-medium", i < stepIndex && "text-muted-foreground")}
          >
            <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border text-xs", i < stepIndex && "border-primary bg-primary text-primary-foreground")}>
              {i < stepIndex ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className="truncate">{s.label}</span>
          </li>
        ))}
      </ol>

      <Card>
        <CardContent>
          {step === "gym" && (
            <form
              noValidate
              className="grid gap-4"
              onSubmit={gymForm.handleSubmit(() => {
                setGym(gymForm.getValues());
                next();
              })}
            >
              <div className="grid gap-2">
                <Label htmlFor="gymName">Gym name</Label>
                <Input
                  id="gymName"
                  autoComplete="organization"
                  aria-invalid={!!ge.gymName}
                  aria-describedby="gymName-error"
                  {...gymForm.register("gymName", {
                    onChange: (e) => {
                      if (!slugEdited) gymForm.setValue("slug", slugify(e.target.value), { shouldValidate: false });
                    },
                  })}
                />
                <FieldError id="gymName-error" message={ge.gymName?.message} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="slug">Your gym&apos;s address</Label>
                <div className="flex items-center rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
                  <span className="pl-3 text-sm text-muted-foreground">gympilot.aatralx.com/g/</span>
                  <input id="slug" className="h-9 min-w-0 flex-1 bg-transparent pr-3 text-sm outline-none" aria-invalid={!!ge.slug} aria-describedby="slug-error slug-hint" {...gymForm.register("slug", { onChange: () => setSlugEdited(true) })} />
                </div>
                <p id="slug-hint" className="text-xs text-muted-foreground">
                  Lowercase letters, numbers and hyphens. Used in every link to your gym. We hold it for you while your request is reviewed.
                </p>
                <FieldError id="slug-error" message={ge.slug?.message} />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="city">City</Label>
                  <Input id="city" autoComplete="address-level2" aria-invalid={!!ge.city} aria-describedby="city-error" {...gymForm.register("city")} />
                  <FieldError id="city-error" message={ge.city?.message} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="membersRange">Members (roughly)</Label>
                  <NativeSelect id="membersRange" {...gymForm.register("membersRange")}>
                    {MEMBERS_RANGES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="locations">Branches</Label>
                  <Input id="locations" type="number" min={1} max={500} aria-invalid={!!ge.locations} aria-describedby="locations-error" {...gymForm.register("locations")} />
                  <FieldError id="locations-error" message={ge.locations?.message} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="timezone">Time zone</Label>
                  <NativeSelect id="timezone" {...gymForm.register("timezone")}>
                    {timezones.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz.replaceAll("_", " ")}
                      </option>
                    ))}
                  </NativeSelect>
                  <FieldError id="timezone-error" message={ge.timezone?.message} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="currency">Currency</Label>
                  <NativeSelect id="currency" {...gymForm.register("currency")}>
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit">Continue</Button>
              </div>
            </form>
          )}

          {step === "owner" && (
            <form
              noValidate
              className="grid gap-4"
              onSubmit={ownerForm.handleSubmit(() => {
                setOwner(ownerForm.getValues());
                next();
              })}
            >
              <div className="grid gap-2">
                <Label htmlFor="ownerName">Your full name</Label>
                <Input id="ownerName" autoComplete="name" aria-invalid={!!oe.ownerName} aria-describedby="ownerName-error" {...ownerForm.register("ownerName")} />
                <FieldError id="ownerName-error" message={oe.ownerName?.message} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="email">Work email</Label>
                  <Input id="email" type="email" autoComplete="email" readOnly={!!signedInAs} aria-invalid={!!oe.email} aria-describedby="email-error email-hint" {...ownerForm.register("email")} />
                  <p id="email-hint" className="text-xs text-muted-foreground">
                    {signedInAs ? "Your account's email." : "We'll send a link to confirm it."}
                  </p>
                  <FieldError id="email-error" message={oe.email?.message} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="phone">Mobile number</Label>
                  <Input id="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" aria-invalid={!!oe.phone} aria-describedby="phone-error phone-hint" {...ownerForm.register("phone")} />
                  <p id="phone-hint" className="text-xs text-muted-foreground">
                    So our team can reach you about your request.
                  </p>
                  <FieldError id="phone-error" message={oe.phone?.message} />
                </div>
              </div>
              <p className="text-sm text-muted-foreground">You&apos;ll choose a password once your request is approved.</p>
              <div className="flex justify-between">
                <Button type="button" variant="outline" onClick={back}>
                  Back
                </Button>
                <Button type="submit">Continue</Button>
              </div>
            </form>
          )}

          {step === "plan" && (
            <form noValidate className="grid gap-4" onSubmit={planForm.handleSubmit(submit)}>
              <fieldset className="grid gap-3 md:grid-cols-3">
                <legend className="mb-3 text-sm font-medium">All plans start with a 14-day free trial once your request is approved</legend>
                {plans.map((plan) => {
                  const selected = selectedPlan === plan.code;
                  return (
                    <label
                      key={plan.code}
                      className={cn(
                        "relative flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                        selected ? "border-primary bg-primary/5" : "hover:bg-accent"
                      )}
                    >
                      <input type="radio" value={plan.code} className="sr-only" {...planForm.register("planCode")} />
                      <span className="flex items-center justify-between font-semibold">
                        {plan.name}
                        {selected && <Check className="size-4 text-primary" aria-hidden />}
                      </span>
                      <span className="text-xl font-bold">
                        {formatMoney(plan.priceMonthlyMinor, plan.currency)}
                        <span className="text-sm font-normal text-muted-foreground"> /month</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{plan.description}</span>
                      <ul className="mt-1 grid gap-1 text-sm">
                        <li>Up to {plan.maxMembers.toLocaleString()} members</li>
                        <li>{plan.maxStaff} staff accounts</li>
                        <li>
                          {plan.maxLocations} location{plan.maxLocations > 1 ? "s" : ""}
                        </li>
                        <li className={plan.featureClassBookings ? "" : "text-muted-foreground line-through"}>Class bookings</li>
                        <li className={plan.featureReports ? "" : "text-muted-foreground line-through"}>Reports</li>
                        <li className={plan.featureCsvExport ? "" : "text-muted-foreground line-through"}>CSV export</li>
                        <li className={plan.featureMobileApp ? "" : "text-muted-foreground line-through"}>Staff mobile app</li>
                        <li className={plan.featureMemberApp ? "" : "text-muted-foreground line-through"}>Member app</li>
                        <li className={plan.featureLiveSessions ? "" : "text-muted-foreground line-through"}>Live video sessions</li>
                        <li className={plan.featureBiometricDevices ? "" : "text-muted-foreground line-through"}>Fingerprint &amp; face attendance</li>
                      </ul>
                    </label>
                  );
                })}
              </fieldset>
              <FieldError id="plan-error" message={planForm.formState.errors.planCode?.message} />
              <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
                <div className="grid content-start gap-2">
                  <Label htmlFor="heardFrom">How did you hear about us?</Label>
                  <NativeSelect id="heardFrom" {...planForm.register("heardFrom")}>
                    <option value="">Prefer not to say</option>
                    {HEARD_FROM.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="message">Anything we should know? (optional)</Label>
                  <Textarea id="message" rows={3} maxLength={1000} placeholder="e.g. when you'd like to start, or what you use today" {...planForm.register("message")} aria-invalid={!!planForm.formState.errors.message} aria-describedby="message-error" />
                  <FieldError id="message-error" message={planForm.formState.errors.message?.message} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">By sending this request you agree that our team may contact you about it by email or phone.</p>
              <div className="flex justify-between">
                <Button type="button" variant="outline" onClick={back} disabled={pending}>
                  Back
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send request
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** After sending: confirm the email (signed out), or wait for review (signed in). */
function RequestSent({ sent, gymName }: { sent: Sent; gymName: string }) {
  const [pending, startTransition] = useTransition();
  const [resent, setResent] = useState(false);
  return (
    <Card>
      <CardContent className="grid gap-3 py-2 text-center" role="status">
        <MailCheck className="mx-auto size-10 text-primary" aria-hidden />
        {sent.needsConfirmation ? (
          <>
            <h2 className="text-xl font-semibold">Check your inbox</h2>
            <p className="text-muted-foreground">
              We sent a link to <span className="font-medium text-foreground">{sent.email}</span>. Click it to confirm your email, and your request for {gymName} goes to our team. The
              link works for 24 hours.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1 text-sm text-muted-foreground">
              Didn&apos;t get it? Check your spam folder, or
              <Button
                variant="link"
                className="h-auto p-0"
                disabled={pending || resent}
                onClick={() =>
                  startTransition(async () => {
                    const r = await resendConfirmationAction({ requestId: sent.requestId });
                    if (!r.ok) return void toast.error(r.error);
                    setResent(true);
                    toast.success("We sent the link again.");
                  })
                }
              >
                {pending && <Loader2 className="animate-spin" aria-hidden />} {resent ? "sent again" : "send it again"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-xl font-semibold">Request sent</h2>
            <p className="text-muted-foreground">
              Thanks! We review every request, usually within one working day. When it&apos;s approved, we&apos;ll email <span className="font-medium text-foreground">{sent.email}</span> a
              link to set up {gymName} and start your 14-day free trial.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
