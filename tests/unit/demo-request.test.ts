import { describe, expect, it } from "vitest";
import { BEST_TIMES, demoRequestSchema, demoStatusSchema } from "@/lib/validation/demo";

/** Book a demo (the sign-in page's button): who is asking and when to call them. */

const valid = {
  contactName: "  Kavya Raman ",
  gymName: "Iron Works Fitness",
  phone: "98765 43210",
  email: "Kavya@Example.com ",
  city: "Madurai",
  bestTime: "Evening",
  message: "",
};

describe("demoRequestSchema", () => {
  it("accepts a complete request, trimming text, lower-casing the email and dropping an empty note", () => {
    expect(demoRequestSchema.parse(valid)).toEqual({
      contactName: "Kavya Raman",
      gymName: "Iron Works Fitness",
      phone: "98765 43210",
      email: "kavya@example.com",
      city: "Madurai",
      bestTime: "Evening",
      message: null,
    });
  });

  it("keeps a note, up to 500 characters", () => {
    expect(demoRequestSchema.parse({ ...valid, message: " Two branches, 400 members. " }).message).toBe("Two branches, 400 members.");
    expect(demoRequestSchema.safeParse({ ...valid, message: "x".repeat(501) }).success).toBe(false);
  });

  it("offers the best times to call as a fixed list", () => {
    expect(BEST_TIMES).toEqual(["Morning", "Afternoon", "Evening", "Any time"]);
    expect(demoRequestSchema.safeParse({ ...valid, bestTime: "Midnight" }).success).toBe(false);
  });

  it("needs a name, the gym's name, a reachable phone, a valid email and the city", () => {
    const r = demoRequestSchema.safeParse({ contactName: "K", gymName: "", phone: "12", email: "not-an-email", city: "", bestTime: "Morning", message: "" });
    expect(r.success).toBe(false);
    const fields = Object.keys(r.success ? {} : r.error.flatten().fieldErrors).sort();
    expect(fields).toEqual(["city", "contactName", "email", "gymName", "phone"]);
  });
});

describe("demoStatusSchema (platform admin marks a request)", () => {
  it("takes a request id and either new or contacted", () => {
    expect(demoStatusSchema.parse({ requestId: " abc ", status: "CONTACTED" })).toEqual({ requestId: "abc", status: "CONTACTED" });
    expect(demoStatusSchema.parse({ requestId: "abc", status: "NEW" }).status).toBe("NEW");
    expect(demoStatusSchema.safeParse({ requestId: "abc", status: "DONE" }).success).toBe(false);
    expect(demoStatusSchema.safeParse({ requestId: "", status: "NEW" }).success).toBe(false);
  });
});
