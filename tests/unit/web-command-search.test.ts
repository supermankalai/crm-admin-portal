import { describe, expect, it } from "vitest";
import { matchCommands, memberHitsFor } from "@/domain/command-search";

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

describe("memberHitsFor", () => {
  const found = { q: "ra", rows: [{ id: "1" }, { id: "2" }] };

  it("shows member results only for the query they were fetched for", () => {
    expect(memberHitsFor(found, "ra")).toEqual(found.rows);
    expect(memberHitsFor(found, "  ra ")).toEqual(found.rows);
    // Typed on to "rajesh" before the new results came back: show none rather than stale ones.
    expect(memberHitsFor(found, "rajesh")).toEqual([]);
  });

  it("shows none for short queries or before any search", () => {
    expect(memberHitsFor(found, "r")).toEqual([]);
    expect(memberHitsFor(null, "rajesh")).toEqual([]);
  });
});
