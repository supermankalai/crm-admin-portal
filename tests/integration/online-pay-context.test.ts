import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { onlinePayContext } from "@/server/services/online-pay/context";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

let w: World;

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await getOwnerDb().onlinePaymentSettings.create({ data: { gymId: w.gymA.id, keyId: "rzp_test_abc123", keySecretEnc: "v1.x", webhookSecretEnc: "v1.y", testMode: true } });
});

afterAll(disconnectAll);

describe("onlinePayContext", () => {
  it("acts as the gym's owner when online payments are set up", async () => {
    const ctx = await onlinePayContext(w.gymA.id);
    expect(ctx).not.toBeNull();
    expect(ctx!.role).toBe("OWNER");
    expect(ctx!.staffId).toBe(w.staff.ownerA.id);
    expect(ctx!.gym.id).toBe(w.gymA.id);
  });

  it("is null for a gym without online payments, or an unknown gym", async () => {
    expect(await onlinePayContext(w.gymB.id)).toBeNull();
    expect(await onlinePayContext("nope")).toBeNull();
  });
});
