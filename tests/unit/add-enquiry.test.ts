import { describe, expect, it } from "vitest";
import { showAddEnquiry } from "@/domain/marketing";
import { permissionsFor, type GymRole } from "@/domain/permissions";

const perms = (role: GymRole) => new Set(permissionsFor(role));
const open = { marketing: true, writable: true };

describe("showAddEnquiry (the top-bar shortcut to Add lead)", () => {
  it("shows for the roles that add leads: owner, manager and front desk", () => {
    expect(showAddEnquiry(perms("OWNER"), open)).toBe(true);
    expect(showAddEnquiry(perms("MANAGER"), open)).toBe(true);
    expect(showAddEnquiry(perms("FRONT_DESK"), open)).toBe(true);
  });

  it("hides from trainers, who can't add leads", () => {
    expect(showAddEnquiry(perms("TRAINER"), open)).toBe(false);
  });

  it("hides when the gym's plan has no Marketing", () => {
    expect(showAddEnquiry(perms("OWNER"), { marketing: false, writable: true })).toBe(false);
  });

  it("hides when the gym is read-only (expired subscription or a support session)", () => {
    expect(showAddEnquiry(perms("OWNER"), { marketing: true, writable: false })).toBe(false);
  });
});
