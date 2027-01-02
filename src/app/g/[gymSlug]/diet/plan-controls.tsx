"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { MemberPicker, type PickedMember } from "@/components/members/member-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { gymBase } from "@/lib/gym-url";
import { giveDietPlanAction, setDietPlanStatusAction } from "./actions";

type Status = "DRAFT" | "ACTIVE" | "ARCHIVED";

/** Move a plan between Active, Draft and Archived. */
export function DietStatusButtons({ gymSlug, planId, status, forMember }: { gymSlug: string; planId: string; status: Status; forMember: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (next: Status, done: string) =>
    start(async () => {
      const r = await setDietPlanStatusAction(gymSlug, { planId, status: next });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.replaced ? `${done} "${r.data.replaced}" was archived.` : done);
      router.refresh();
    });
  return (
    <>
      {status !== "ACTIVE" && (
        <Button variant="outline" disabled={pending} onClick={() => set("ACTIVE", forMember ? "Plan is active. The member sees it in the app." : "Template is ready to give.")}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Make active
        </Button>
      )}
      {status !== "ARCHIVED" && (
        <Button variant="outline" disabled={pending} onClick={() => set("ARCHIVED", "Plan archived.")}>
          Archive
        </Button>
      )}
    </>
  );
}

/** From the member page: pick one of the gym's templates and give a copy to this member. */
export function GiveTemplateToMember({ gymSlug, memberId, memberName, templates, today, label = "Give a template" }: { gymSlug: string; memberId: string; memberName: string; templates: { id: string; title: string; detail: string }[]; today: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(templates[0]?.id ?? "");
  const [reviewOn, setReviewOn] = useState("");
  const [pending, start] = useTransition();
  const fid = useId();
  const give = () =>
    start(async () => {
      const r = await giveDietPlanAction(gymSlug, { planId, memberId, reviewOn });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.replaced ? `Plan given. "${r.data.replaced}" was archived.` : `Plan given. ${memberName} sees it in the app.`);
      setOpen(false);
      router.refresh();
    });
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={!templates.length} title={templates.length ? undefined : "No templates yet. Build one under Diet plans."}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Give {memberName} a diet plan</DialogTitle>
            <DialogDescription>A copy of the template becomes their plan, in place of the one they have now. Change their copy after if needed.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`${fid}-t`}>Template</Label>
              <NativeSelect id={`${fid}-t`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.detail})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${fid}-r`}>Review on (optional)</Label>
              <Input id={`${fid}-r`} type="date" min={today} value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} className="w-48" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={give} disabled={pending || !planId}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Give plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Copy a plan to a member as their active diet plan. Trainers pick from their own clients; owners
 * and managers (`anyMember`) search every member, as the server allows them to.
 */
export function GiveDietPlan({ gymSlug, planId, clients, anyMember = false, today }: { gymSlug: string; planId: string; clients: { memberId: string; name: string }[]; anyMember?: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [clientId, setClientId] = useState(clients[0]?.memberId ?? "");
  const [picked, setPicked] = useState<PickedMember | null>(null);
  const [reviewOn, setReviewOn] = useState("");
  const memberId = anyMember ? (picked?.id ?? "") : clientId;
  const [pending, start] = useTransition();
  const selectId = useId();
  const give = () =>
    start(async () => {
      const r = await giveDietPlanAction(gymSlug, { planId, memberId, reviewOn });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.replaced ? `Plan given. Their previous plan, "${r.data.replaced}", was archived.` : "Plan given. The member sees it in the app.");
      setOpen(false);
      router.push(`${gymBase(gymSlug)}/diet/${r.data.planId}`);
    });
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!anyMember && !clients.length} title={anyMember || clients.length ? undefined : "You have no assigned clients"}>
        <UserPlus aria-hidden /> Give to a member
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Give this diet plan to a member</DialogTitle>
            <DialogDescription>A copy becomes their diet plan and replaces the one they have now. You can change their copy for them after.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              {anyMember ? (
                <>
                  <Label>Member</Label>
                  <MemberPicker gymSlug={gymSlug} value={picked} onChange={setPicked} />
                </>
              ) : (
                <>
                  <Label htmlFor={selectId}>Client</Label>
                  <NativeSelect id={selectId} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    {clients.map((c) => (
                      <option key={c.memberId} value={c.memberId}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${selectId}-review`}>Review on (optional)</Label>
              <Input id={`${selectId}-review`} type="date" min={today} value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} className="w-48" />
              <p className="text-xs text-muted-foreground">When you plan to check progress and adjust the plan. Shown on the member page.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={give} disabled={pending || !memberId}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Give plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
