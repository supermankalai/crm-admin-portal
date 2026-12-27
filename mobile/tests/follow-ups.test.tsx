import { markCallStarted, takeReturnedCall } from "@/lib/follow-up-queries";
import { targetRoute } from "@/lib/inbox-queries";

describe("follow-ups: routing and the pending call", () => {
  it("lead notifications open Follow-ups only where the role has it", () => {
    expect(targetRoute(null, "FRONT_DESK", { followUps: true }, "LEAD_FOLLOW_UP_DUE")).toBe("/followups");
    expect(targetRoute(null, "OWNER", { followUps: true }, "LEAD_NEW")).toBe("/followups");
    expect(targetRoute(null, "OWNER", { followUps: false }, "LEAD_NEW")).toBeNull();
    expect(targetRoute("alerts", "OWNER", { followUps: true }, "PAYMENT_OVERDUE")).toBe("/alerts");
  });

  it("remembers a call for two hours, once", () => {
    markCallStarted("l1", 1_000);
    expect(takeReturnedCall(1_000 + 60_000)).toBe("l1");
    expect(takeReturnedCall(1_000 + 60_000)).toBeNull();
    markCallStarted("l2", 0);
    expect(takeReturnedCall(2 * 60 * 60 * 1000 + 1)).toBeNull();
  });
});
