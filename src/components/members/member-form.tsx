"use client";

import { gymBase } from "@/lib/gym-url";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { GENDER_LABELS, GENDERS } from "@/domain/gender";
import { memberContactUpdateSchema, memberSchema, type MemberFormValues, type MemberInput } from "@/lib/validation/members";
import { createMemberAction, updateMemberAction } from "@/app/g/[gymSlug]/members/actions";

type Mode = { kind: "create" } | { kind: "edit"; memberId: string; contactOnly: boolean };

const EMPTY: MemberFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  address: "",
  dateOfBirth: "",
  healthNotes: "",
  gender: "",
  emergencyContact: { name: "", phone: "", relation: "" },
};

function err(errors: FieldErrors<MemberFormValues>, path: string): string | undefined {
  const parts = path.split(".");
  let node: unknown = errors;
  for (const p of parts) node = (node as Record<string, unknown> | undefined)?.[p];
  return (node as { message?: string } | undefined)?.message;
}

/** One part of the form: its name and a line on the left (above on narrow panels), the fields on the right. */
function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-5 px-5 py-6 sm:px-7 @2xl:grid-cols-[210px_minmax(0,1fr)] @2xl:gap-8">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      <div className="grid content-start gap-4 @lg:grid-cols-2">{children}</div>
    </section>
  );
}

export function MemberForm({
  gymSlug,
  mode,
  defaults,
  canManageBilling,
  heading,
}: {
  gymSlug: string;
  mode: Mode;
  defaults?: MemberFormValues;
  canManageBilling: boolean;
  heading: { title: string; description?: string };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [planLimit, setPlanLimit] = useState<string | null>(null);
  const contactOnly = mode.kind === "edit" && mode.contactOnly;
  const schema = contactOnly ? memberContactUpdateSchema.omit({ memberId: true }) : memberSchema;
  const form = useForm<MemberFormValues, unknown, MemberInput>({
    // Same schema the server validates with; contact-only staff get the contact subset.
    resolver: zodResolver(schema as typeof memberSchema),
    defaultValues: { ...EMPTY, ...defaults },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      setPlanLimit(null);
      // Send the raw form values: the server action validates them again with the same schema
      // (sending the already-transformed output would fail that second parse).
      const raw = form.getValues();
      const payload = contactOnly ? { email: raw.email, phone: raw.phone, address: raw.address, emergencyContact: raw.emergencyContact } : raw;
      const result = mode.kind === "create" ? await createMemberAction(gymSlug, payload) : await updateMemberAction(gymSlug, { ...payload, memberId: mode.memberId });
      if (!result.ok) {
        if (result.code === "plan_limit") return setPlanLimit(result.error);
        for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof MemberFormValues, { message: messages[0] });
        }
        toast.error(result.error);
        return;
      }
      const id = mode.kind === "create" ? (result.data as { id: string }).id : mode.memberId;
      toast.success(mode.kind === "create" ? "Member added." : "Changes saved.");
      router.push(`${gymBase(gymSlug)}/members/${id}`);
      router.refresh();
    })
  );

  const field = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}, hint?: string, wide = false) => {
    const message = err(errors, name);
    const id = name.replace(".", "-");
    return (
      <div className={wide ? "grid content-start gap-2 @lg:col-span-2" : "grid content-start gap-2"}>
        <Label htmlFor={id}>{label}</Label>
        <Input id={id} aria-invalid={!!message} aria-describedby={`${id}-msg`} {...props} {...form.register(name as keyof MemberFormValues)} />
        {(message || hint) && (
          <p id={`${id}-msg`} className={message ? "text-[13px] text-bad-text" : "text-xs text-muted-foreground"}>
            {message ?? hint}
          </p>
        )}
      </div>
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="@container rounded-[22px] border bg-card shadow-card">
      <header className="px-5 pt-6 pb-2 sm:px-7 sm:pt-7">
        <h1 className="type-title">{heading.title}</h1>
        {heading.description && <p className="mt-1.5 text-sm text-muted-foreground">{heading.description}</p>}
      </header>
      {planLimit && (
        <div className="px-5 pt-4 sm:px-7">
          <UpgradeNotice message={planLimit} canManageBilling={canManageBilling} />
        </div>
      )}
      <div className="divide-y">
        {!contactOnly && (
          <Section title="About" description="Name, birthday and gender.">
            {field("firstName", "First name", { autoComplete: "given-name" })}
            {field("lastName", "Last name", { autoComplete: "family-name" })}
            {field("dateOfBirth", "Date of birth", { type: "date" }, "Optional. Stored encrypted.")}
            <div className="grid content-start gap-2">
              <Label htmlFor="gender">Gender</Label>
              <NativeSelect id="gender" aria-describedby="gender-hint" {...form.register("gender")}>
                <option value="">Not set</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {GENDER_LABELS[g]}
                  </option>
                ))}
              </NativeSelect>
              <p id="gender-hint" className="text-xs text-muted-foreground">
                Optional. Picks the default picture in the member app.
              </p>
            </div>
          </Section>
        )}
        <Section title="Contact" description="Phone and address are stored encrypted.">
          {field("phone", "Phone", { type: "tel", autoComplete: "tel" })}
          {field("email", "Email", { type: "email", autoComplete: "email" }, "Must be unique within this gym.")}
          {field("address", "Address", { autoComplete: "street-address" }, undefined, true)}
        </Section>
        <Section title="Emergency contact" description="Who to call if something happens at the gym.">
          {field("emergencyContact.name", "Contact name")}
          {field("emergencyContact.phone", "Contact phone", { type: "tel" })}
          {field("emergencyContact.relation", "Relationship", { placeholder: "For example, spouse" })}
        </Section>
        {mode.kind === "create" && (
          <Section title="WhatsApp updates" description="Welcome, receipts and renewal reminders from the gym's WhatsApp number, once it's connected.">
            <label className="flex items-start gap-2.5 text-sm @lg:col-span-2">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" {...form.register("whatsappOptIn")} />
              <span>The client agreed to receive WhatsApp messages from the gym.</span>
            </label>
          </Section>
        )}
        {!contactOnly && (
          <Section title="Health notes" description="Injuries, conditions or anything trainers should know. Stored encrypted.">
            <div className="grid gap-2 @lg:col-span-2">
              <Label htmlFor="healthNotes" className="sr-only">
                Health notes
              </Label>
              <Textarea id="healthNotes" rows={4} aria-invalid={!!errors.healthNotes} {...form.register("healthNotes")} />
              {errors.healthNotes && <p className="text-[13px] text-bad-text">{errors.healthNotes.message}</p>}
            </div>
          </Section>
        )}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t px-5 py-4 sm:px-7">
        <Button type="button" variant="outline" onClick={() => router.back()} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {mode.kind === "create" ? "Add member" : "Save changes"}
        </Button>
      </footer>
    </form>
  );
}
