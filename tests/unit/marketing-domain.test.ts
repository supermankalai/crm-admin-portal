import { describe, expect, it } from "vitest";
import { canStaffMoveStage, conversionRate, sourceFromParam, stageAfterTrialVisit } from "@/domain/marketing";
import { can } from "@/domain/permissions";
import { joinFormSchema, leadInputSchema, markLostSchema } from "@/lib/validation/marketing";

/** Marketing rules shared by the web portal, the join page and (later) the apps. */

describe("canStaffMoveStage", () => {
  it("allows ordinary moves between open stages", () => {
    expect(canStaffMoveStage("NEW", "TRIAL_BOOKED")).toBe(true);
    expect(canStaffMoveStage("NEW", "CONTACTED")).toBe(true);
  });
  it("never lets staff mark a lead joined (only a sale does)", () => {
    expect(canStaffMoveStage("TRIAL_VISITED", "JOINED")).toBe(false);
  });
  it("never moves a joined lead", () => {
    expect(canStaffMoveStage("JOINED", "CONTACTED")).toBe(false);
  });
  it("reopens a lost lead", () => {
    expect(canStaffMoveStage("LOST", "CONTACTED")).toBe(true);
  });
  it("sends Lost through markLost (it needs a reason)", () => {
    expect(canStaffMoveStage("NEW", "LOST")).toBe(false);
  });
  it("refuses a move to the same stage", () => {
    expect(canStaffMoveStage("NEW", "NEW")).toBe(false);
  });
});

describe("stageAfterTrialVisit", () => {
  it("moves leads that haven't visited yet", () => {
    for (const s of ["NEW", "CONTACTED", "TRIAL_BOOKED"] as const) expect(stageAfterTrialVisit(s)).toBe("TRIAL_VISITED");
  });
  it("leaves visited, joined and lost leads alone", () => {
    for (const s of ["TRIAL_VISITED", "JOINED", "LOST"] as const) expect(stageAfterTrialVisit(s)).toBeNull();
  });
});

describe("sourceFromParam", () => {
  it("maps short names from shared links", () => {
    expect(sourceFromParam("IG")).toBe("INSTAGRAM");
    expect(sourceFromParam("fb")).toBe("FACEBOOK");
    expect(sourceFromParam("google")).toBe("GOOGLE");
  });
  it("returns null for unknown or missing", () => {
    expect(sourceFromParam("tiktok")).toBeNull();
    expect(sourceFromParam(undefined)).toBeNull();
  });
});

describe("conversionRate", () => {
  it("is a whole percent", () => expect(conversionRate(14, 31)).toBe(45));
  it("is 0 with nothing to convert", () => expect(conversionRate(1, 0)).toBe(0));
});

describe("validation", () => {
  const form = { name: "Priya M", phone: "98765 43210", consent: false };
  it("join form accepts a filled honeypot (the service drops it quietly)", () => {
    expect(joinFormSchema.parse({ ...form, website: "x" }).website).toBe("x"); // dropped by the service, not refused
  });
  it("join form accepts an Indian mobile with spaces", () => {
    expect(joinFormSchema.safeParse(form).success).toBe(true);
  });
  it("join form rejects a too-short phone", () => {
    expect(joinFormSchema.safeParse({ ...form, phone: "123" }).success).toBe(false);
  });
  it("lost needs a reason", () => {
    expect(markLostSchema.safeParse({ leadId: "x", note: "" }).success).toBe(false);
  });
  it("a referral needs the referring member", () => {
    expect(leadInputSchema.safeParse({ firstName: "A", phone: "9876543210", source: "REFERRAL" }).success).toBe(false);
    expect(leadInputSchema.safeParse({ firstName: "A", phone: "9876543210", source: "REFERRAL", referredByMemberId: "m1" }).success).toBe(true);
  });
});

describe("permissions", () => {
  it("front desk manages leads but not marketing settings", () => {
    expect(can("FRONT_DESK", "leads.manage")).toBe(true);
    expect(can("FRONT_DESK", "marketing.manage")).toBe(false);
  });
  it("trainers have no lead access", () => {
    expect(can("TRAINER", "leads.view")).toBe(false);
    expect(can("TRAINER", "leads.manage")).toBe(false);
  });
  it("managers have all three", () => {
    for (const p of ["leads.view", "leads.manage", "marketing.manage"] as const) expect(can("MANAGER", p)).toBe(true);
  });
});
