import { describe, expect, it } from "vitest";
import { matchCommands } from "@/domain/command-search";

const items = [
  { label: "Payments", keywords: ["invoice", "dues"] },
  { label: "Record a payment" },
  { label: "Members" },
  { label: "Add member" },
  { label: "Plan & billing" },
];
const labels = (q: string) => matchCommands(items, q).map((i) => i.label);

describe("matchCommands", () => {
  it("returns everything for an empty or blank query", () => {
    expect(labels("")).toHaveLength(items.length);
    expect(labels("   ")).toHaveLength(items.length);
  });

  it("matches word prefixes, ignoring case", () => {
    expect(labels("pay")).toEqual(["Payments", "Record a payment"]);
    expect(labels("MEM")).toEqual(["Members", "Add member"]);
  });

  it("needs every query word to match", () => {
    expect(labels("rec pay")).toEqual(["Record a payment"]);
    expect(labels("add pay")).toEqual([]);
  });

  it("matches keywords", () => {
    expect(labels("invoice")).toEqual(["Payments"]);
  });

  it("does not match the middle of a word", () => {
    expect(labels("ments")).toEqual([]);
  });

  it("ignores punctuation in labels", () => {
    expect(labels("billing")).toEqual(["Plan & billing"]);
  });
});
