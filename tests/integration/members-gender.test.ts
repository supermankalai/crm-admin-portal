import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMember, updateMember } from "@/server/services/members/commands";
import { memberSchema, memberUpdateSchema } from "@/lib/validation/members";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Members have an optional gender (used for the app's default avatar), set by the front desk. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
let w: World;
let owner: TenantContext;
const raw = (firstName: string, gender?: string | null) => ({ firstName, lastName: "Test", dateOfBirth: "", healthNotes: "", email: "", phone: "", address: "", emergencyContact: { name: "", phone: "", relation: "" }, gender });
const person = (firstName: string, gender?: string | null) => memberSchema.parse(raw(firstName, gender));

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findUniqueOrThrow({ where: { code: "TEST" } });
  await db.gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE" } });
  await db.gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db.gymCounter.create({ data: { gymId: w.gymA.id, key: "member", value: 1 } });
  owner = (await resolveTenant({ id: w.users.ownerA.id, name: w.users.ownerA.name, email: w.users.ownerA.email, isSuperAdmin: false }, "gym-a"))!;
});

afterAll(disconnectAll);

describe("member gender", () => {
  it("is stored when a member is added, and can be changed or cleared", async () => {
    const { id } = await createMember(owner, person("Fatima", "FEMALE"), meta);
    const db = getOwnerDb();
    expect((await db.member.findUniqueOrThrow({ where: { id } })).gender).toBe("FEMALE");

    await updateMember(owner, id, memberUpdateSchema.parse({ ...raw("Fatima", "OTHER"), memberId: id }), meta);
    expect((await db.member.findUniqueOrThrow({ where: { id } })).gender).toBe("OTHER");

    await updateMember(owner, id, memberUpdateSchema.parse({ ...raw("Fatima", ""), memberId: id }), meta);
    expect((await db.member.findUniqueOrThrow({ where: { id } })).gender).toBeNull();
  });

  it("is optional, and only takes the known values", () => {
    expect(person("Noor").gender ?? null).toBeNull();
    expect(person("Noor", "").gender ?? null).toBeNull();
    expect(memberSchema.safeParse(raw("Noor", "ROBOT")).success).toBe(false);
  });
});
