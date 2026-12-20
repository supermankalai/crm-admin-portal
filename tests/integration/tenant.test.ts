import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appDb } from "@/server/db/client";
import { withAnonymous } from "@/server/db/context";
import { ForbiddenError, GymReadOnlyError, NotFoundError, ValidationError } from "@/server/errors";
import { listMembers } from "@/server/services/members/list";
import { listMyGyms } from "@/server/services/my-gyms";
import { approveTrialRequest, completeSignupExistingUser, completeSignupNewOwner, confirmTrialRequest, getSignupLink, getTrialRequest, listTrialRequests, rejectTrialRequest, requestTrial, resendConfirmation, saveTrialNote, sendSetupReminders } from "@/server/services/signup";
import { assertCan, assertWritable } from "@/server/tenant/guards";
import { resolveTenant } from "@/server/tenant/resolve";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * The tenant layer and sign-up, using the real app services against gym_saas_test
 * through the restricted gym_app role.
 */

let w: World;
const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const asSessionUser = (u: { id: string; name: string; email: string }, isSuperAdmin = false) => ({ ...u, isSuperAdmin });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const plan = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await owner.gymSubscription.createMany({
    data: [
      { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000) },
      { gymId: w.gymB.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 40 * 86_400_000), currentPeriodEnd: new Date(Date.now() - 86_400_000) },
    ],
  });
  await owner.gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE" } });
  await owner.gym.update({ where: { id: w.gymB.id }, data: { status: "ACTIVE" } });
  await owner.platformPlan.create({
    data: { code: "STARTER", name: "Starter", priceMonthlyMinor: 199900, maxMembers: 150, maxStaff: 8, maxLocations: 1, featureReports: false, featureCsvExport: false, featureClassBookings: true },
  });
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("resolveTenant (the only way a TenantContext is built)", () => {
  it("resolves a gym for its active staff with role, permissions, plan and access", async () => {
    const ctx = await resolveTenant(asSessionUser(w.users.ownerA), "gym-a");
    expect(ctx).not.toBeNull();
    expect(ctx!.gym.id).toBe(w.gymA.id);
    expect(ctx!.role).toBe("OWNER");
    expect(ctx!.permissions.has("settings.manage")).toBe(true);
    expect(ctx!.plan?.code).toBe("TEST");
    expect(ctx!.access.writable).toBe(true);
  });

  it("returns null for a gym the user does not belong to", async () => {
    expect(await resolveTenant(asSessionUser(w.users.ownerA), "gym-b")).toBeNull();
  });

  it("returns null for a removed staff member", async () => {
    expect(await resolveTenant(asSessionUser(w.users.removedA), "gym-a")).toBeNull();
  });

  it("returns null for a super admin without a staff role (no casual browsing)", async () => {
    expect(await resolveTenant(asSessionUser(w.users.superAdmin, true), "gym-b")).toBeNull();
  });

  it("rejects malformed slugs without touching the database", async () => {
    expect(await resolveTenant(asSessionUser(w.users.ownerA), "../gym-a")).toBeNull();
    expect(await resolveTenant(asSessionUser(w.users.ownerA), "GYM-A")).toBeNull();
  });

  it("front desk gets a narrower permission set", async () => {
    const ctx = await resolveTenant(asSessionUser(w.users.deskA), "gym-a");
    expect(ctx!.role).toBe("FRONT_DESK");
    expect(() => assertCan(ctx!, "payments.refund")).toThrow(ForbiddenError);
    expect(() => assertCan(ctx!, "checkin.perform")).not.toThrow();
  });

  it("an expired subscription makes the gym read-only for writes", async () => {
    const ctx = await resolveTenant(asSessionUser(w.users.ownerB), "gym-b");
    expect(ctx!.access).toMatchObject({ writable: false, reason: "subscription_expired" });
    expect(() => assertWritable(ctx!)).toThrow(GymReadOnlyError);
  });
});

describe("tenant-scoped services", () => {
  it("the member list returns only the current gym's members", async () => {
    const ctxA = (await resolveTenant(asSessionUser(w.users.ownerA), "gym-a"))!;
    const result = await listMembers(ctxA, {});
    expect(result.total).toBe(1);
    expect(result.rows.map((r) => r.name)).toEqual(["Alice Anand"]);
  });
});

describe("free trial sign-up (needs platform approval)", () => {
  const gym = (slug: string, planCode = "STARTER") => ({
    gymName: `Gym ${slug}`,
    slug,
    timezone: "Europe/London",
    currency: "GBP",
    planCode,
    city: "London",
    membersRange: "100-300",
    locations: 2,
    heardFrom: "Google search",
    message: null,
  });
  const nia = { ownerName: "Nia Owner", email: "nia@new.example", phone: "+44 7700 900123" };
  const tokenOf = (link: string) => link.split("/").pop()!;
  /** The confirmation email's link isn't readable here: give the request a known one and click it. */
  const confirm = async (requestId: string) => {
    const token = `confirm-${requestId}-${"x".repeat(20)}`;
    await getOwnerDb().trialRequest.update({ where: { id: requestId }, data: { confirmTokenHash: createHash("sha256").update(token).digest("hex") } });
    return confirmTrialRequest(token, meta);
  };
  let niaRequest = "";

  it("asking creates only an unconfirmed request: no gym, no account, the address held", async () => {
    const r = await requestTrial(gym("new-gym"), { requester: nia }, meta);
    niaRequest = r.requestId;
    expect(r).toMatchObject({ email: "nia@new.example", needsConfirmation: true });
    const owner = getOwnerDb();
    expect(await owner.trialRequest.findUniqueOrThrow({ where: { id: r.requestId } })).toMatchObject({
      status: "UNCONFIRMED",
      phone: "+44 7700 900123",
      city: "London",
      membersRange: "100-300",
      locations: 2,
      heardFrom: "Google search",
      tokenHash: null,
    });
    expect(await owner.gym.count({ where: { slug: "new-gym" } })).toBe(0);
    expect(await owner.user.count({ where: { email: "nia@new.example" } })).toBe(0);

    // The address is held, a gym's address is taken, real plans only.
    await expect(requestTrial(gym("new-gym"), { requester: { ...nia, email: "other@new.example" } }, meta)).rejects.toMatchObject({ fieldErrors: { slug: [expect.stringMatching(/already taken/)] } });
    await expect(requestTrial(gym("gym-a"), { requester: { ...nia, email: "x@new.example" } }, meta)).rejects.toMatchObject({ fieldErrors: { slug: [expect.any(String)] } });
    await expect(requestTrial(gym("plan-gym", "PLATINUM"), { requester: { ...nia, email: "p@new.example" } }, meta)).rejects.toMatchObject({ fieldErrors: { planCode: [expect.any(String)] } });
    // Unconfirmed requests can't be approved.
    await expect(approveTrialRequest(w.users.superAdmin.id, niaRequest, meta)).rejects.toThrow(/hasn't confirmed/);
  });

  it("asking again before confirming replaces the unconfirmed request; a resend replaces its link", async () => {
    const again = await requestTrial(gym("new-gym"), { requester: nia }, meta);
    expect(await getOwnerDb().trialRequest.count({ where: { email: "nia@new.example" } })).toBe(1);
    niaRequest = again.requestId;
    await expect(resendConfirmation(niaRequest)).resolves.toEqual({ email: "nia@new.example" });
    expect(await getOwnerDb().trialRequest.findUniqueOrThrow({ where: { id: niaRequest } })).toMatchObject({ confirmSends: 2 });
  });

  it("confirming the email sends it for review; once only", async () => {
    await expect(confirm(niaRequest)).resolves.toEqual({ gymName: "Gym new-gym", email: "nia@new.example" });
    expect(await getOwnerDb().trialRequest.findUniqueOrThrow({ where: { id: niaRequest } })).toMatchObject({ status: "PENDING", confirmTokenHash: null });
    expect(await getOwnerDb().platformAuditLog.count({ where: { action: "trial_request.confirm", targetId: niaRequest } })).toBe(1);
    await expect(confirmTrialRequest(`confirm-${niaRequest}-${"x".repeat(20)}`, meta)).rejects.toMatchObject({ fieldErrors: { token: [expect.stringMatching(/isn't valid/)] } });
    // One open request per email.
    await expect(requestTrial(gym("second-gym"), { requester: nia }, meta)).rejects.toMatchObject({ fieldErrors: { email: [expect.stringMatching(/already a request/)] } });
  });

  it("visitors can't read or write requests directly; only platform admins review them", async () => {
    expect(await withAnonymous((tx) => tx.trialRequest.count())).toBe(0);
    await expect(withAnonymous((tx) => tx.trialRequest.updateMany({ data: { status: "APPROVED" } }))).resolves.toEqual({ count: 0 });
    await expect(approveTrialRequest(w.users.ownerA.id, niaRequest, meta)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listTrialRequests(w.users.superAdmin.id, "PENDING")).rows.map((r) => r.slug)).toEqual(["new-gym"]);
    await expect(listTrialRequests(w.users.ownerA.id, "PENDING")).resolves.toMatchObject({ rows: [] });
    await saveTrialNote(w.users.superAdmin.id, niaRequest, "Called on Monday; wants a demo.", meta);
    const detail = await getTrialRequest(w.users.superAdmin.id, niaRequest);
    expect(detail.request).toMatchObject({ internalNote: "Called on Monday; wants a demo.", phone: "+44 7700 900123" });
    expect(detail.history.map((h) => h.action)).toEqual(["trial_request.create", "trial_request.confirm", "trial_request.note"]);
  });

  it("no gym can be created without an approved link", async () => {
    const error = await withAnonymous((tx) => tx.$queryRaw`SELECT * FROM signup_create_gym(${"not-a-real-link-hash"}, ${"Eve"}, ${"$argon2id$x"})`).catch((e: unknown) => e);
    expect(String(error)).toMatch(/signup:link_invalid/);
    expect(await completeSignupNewOwner("x".repeat(43), { ownerName: "Eve", password: "Strong-Pass1" }, meta).catch((e: unknown) => e)).toBeInstanceOf(ValidationError);
  });

  it("approval emails a single-use link; following it creates the owner, the gym and the 14-day trial", async () => {
    const approved = await approveTrialRequest(w.users.superAdmin.id, niaRequest, meta);
    expect(approved).toMatchObject({ emailed: true, email: "nia@new.example", resend: false });
    const token = tokenOf(approved.link);
    expect(approved.link).toMatch(/\/signup\/complete\/[A-Za-z0-9_-]{40,}$/);
    expect(await getSignupLink(token)).toMatchObject({ gymName: "Gym new-gym", slug: "new-gym", planName: "Starter", email: "nia@new.example", hasAccount: false });

    const result = await completeSignupNewOwner(token, { ownerName: "Nia Owner", password: "Strong-Pass1" }, meta);
    const owner = getOwnerDb();
    const created = await owner.gym.findUniqueOrThrow({ where: { slug: "new-gym" }, include: { subscription: true, locations: true, openingHours: true, counters: true, staff: true } });
    expect(created.id).toBe(result!.gymId);
    expect(created).toMatchObject({ status: "TRIAL", timezone: "Europe/London", currency: "GBP", name: "Gym new-gym" });
    expect(created.subscription).toMatchObject({ status: "TRIALING" });
    expect(Math.round((created.subscription!.trialEndsAt!.getTime() - created.createdAt.getTime()) / 86_400_000)).toBe(14);
    expect(created.locations).toHaveLength(1);
    expect(created.openingHours).toHaveLength(7);
    expect(created.counters.map((c) => c.key).sort()).toEqual(["invoice", "member"]);
    expect(created.staff).toEqual([expect.objectContaining({ role: "OWNER", userId: result!.userId })]);
    const user = await owner.user.findUniqueOrThrow({ where: { id: result!.userId } });
    expect(user).toMatchObject({ email: "nia@new.example", name: "Nia Owner" });
    expect(user.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(await owner.trialRequest.findUniqueOrThrow({ where: { id: niaRequest } })).toMatchObject({ status: "COMPLETED", gymId: created.id, tokenHash: null });
    expect(await owner.platformAuditLog.count({ where: { gymId: created.id, action: "gym.signup" } })).toBe(1);
    const ctx = await resolveTenant({ id: user.id, name: user.name, email: user.email ?? "", isSuperAdmin: false }, "new-gym");
    expect(ctx).toMatchObject({ role: "OWNER", access: { writable: true, isTrial: true } });

    // Used once: gone.
    expect(await getSignupLink(token)).toBeNull();
    await expect(completeSignupNewOwner(token, { ownerName: "Nia", password: "Strong-Pass1" }, meta)).rejects.toMatchObject({ fieldErrors: { token: [expect.stringMatching(/isn't valid/)] } });
  });

  it("a fresh link replaces the old one, links expire, and a reminder goes out once after 3 days", async () => {
    const r = await requestTrial(gym("resend-gym"), { requester: { ownerName: "Raj", email: "raj@new.example", phone: "+91 98765 43210" } }, meta);
    await confirm(r.requestId);
    const first = tokenOf((await approveTrialRequest(w.users.superAdmin.id, r.requestId, meta)).link);
    const second = tokenOf((await approveTrialRequest(w.users.superAdmin.id, r.requestId, meta)).link);
    expect(await getSignupLink(first)).toBeNull();
    expect(await getSignupLink(second)).not.toBeNull();

    const owner = getOwnerDb();
    await owner.trialRequest.update({ where: { id: r.requestId }, data: { reviewedAt: new Date(Date.now() - 4 * 86_400_000) } });
    expect(await sendSetupReminders(owner)).toMatchObject({ due: 1, sent: 1 });
    expect(await sendSetupReminders(owner)).toMatchObject({ due: 0 });
    expect(await getSignupLink(second)).toBeNull(); // the reminder carries a fresh link

    await owner.trialRequest.update({ where: { id: r.requestId }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
    await expect(completeSignupNewOwner(second, { ownerName: "Raj", password: "Strong-Pass1" }, meta)).rejects.toBeInstanceOf(ValidationError);
  });

  it("a rejected request can't be completed, and frees its address", async () => {
    const r = await requestTrial(gym("reject-gym"), { requester: { ownerName: "Ola", email: "ola@new.example", phone: "+44 7700 900456" } }, meta);
    await confirm(r.requestId);
    const token = tokenOf((await approveTrialRequest(w.users.superAdmin.id, r.requestId, meta)).link);
    await expect(rejectTrialRequest(w.users.superAdmin.id, r.requestId, "We only work with gyms in India for now.", meta)).resolves.toEqual({ emailed: true });
    expect(await getOwnerDb().trialRequest.findUniqueOrThrow({ where: { id: r.requestId } })).toMatchObject({ status: "REJECTED", decisionNote: "We only work with gyms in India for now.", tokenHash: null });
    expect(await getSignupLink(token)).toBeNull();
    await expect(approveTrialRequest(w.users.superAdmin.id, r.requestId, meta)).rejects.toThrow(/rejected/);
    await expect(requestTrial(gym("reject-gym"), { requester: { ownerName: "Pia", email: "pia@new.example", phone: "+44 7700 900789" } }, meta)).resolves.toBeTruthy();
  });

  it("an existing account signs in to finish; a signed-in user's request skips email confirmation", async () => {
    // Asked anonymously with an email that has an account: they must sign in, not create a second one.
    const r = await requestTrial(gym("owner-a-second"), { requester: { ownerName: "Owner A", email: "OWNER.A@test.example", phone: "+91 98765 00001" } }, meta);
    await confirm(r.requestId);
    const token = tokenOf((await approveTrialRequest(w.users.superAdmin.id, r.requestId, meta)).link);
    expect(await getSignupLink(token)).toMatchObject({ hasAccount: true });
    await expect(completeSignupNewOwner(token, { ownerName: "Again", password: "Strong-Pass1" }, meta)).rejects.toMatchObject({ fieldErrors: { email: [expect.stringMatching(/Sign in/)] } });
    // Signed in as someone else: refused.
    await expect(completeSignupExistingUser(w.users.ownerB.id, token, meta)).rejects.toMatchObject({ fieldErrors: { email: [expect.stringMatching(/different account/)] } });
    await completeSignupExistingUser(w.users.ownerA.id, token, meta);

    // Signed in: their account's email, straight to review (with the phone they gave).
    const own = await requestTrial(gym("desk-own"), { userId: w.users.deskA.id, requester: { ownerName: "Desk A", phone: "+91 98765 00002" } }, meta);
    expect(own).toMatchObject({ email: "desk.a@test.example", needsConfirmation: false });
    expect(await getOwnerDb().trialRequest.findUniqueOrThrow({ where: { id: own.requestId } })).toMatchObject({ status: "PENDING", phone: "+91 98765 00002" });
    await completeSignupExistingUser(w.users.deskA.id, tokenOf((await approveTrialRequest(w.users.superAdmin.id, own.requestId, meta)).link), meta);
    expect((await listMyGyms(w.users.deskA.id)).map((g) => [g.gym.slug, g.role]).sort()).toEqual([
      ["desk-own", "OWNER"],
      ["gym-a", "FRONT_DESK"],
    ]);
  });
});
