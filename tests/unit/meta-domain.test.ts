import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { META_EVENT_FOR_STAGE, isAuthError, mapMetaLead, moneyFromMeta, nextRetryAt } from "@/domain/meta";
import { EnvValidationError, parseEnv } from "@/server/env";

/** Meta lead mapping, retry timing and error rules (docs/MARKETING_META.md). */

const f = (name: string, ...values: string[]) => ({ name, values });

describe("mapMetaLead", () => {
  it("maps Meta's standard fields and the gym's own questions", () => {
    expect(
      mapMetaLead([
        f("full_name", "Priya Raman"),
        f("phone_number", "+919876543210"),
        f("email", "p@x.in"),
        f("what_is_your_goal?", "Lose weight"),
        f("best_time_to_call", "Evening"),
        f("anything_else", "knee injury"),
      ])
    ).toEqual({ firstName: "Priya", lastName: "Raman", phone: "+919876543210", email: "p@x.in", goal: "WEIGHT_LOSS", preferredTime: "EVENING", consent: false, whatsapp: false, note: "anything else: knee injury", test: false });
  });

  it("prefers first and last name fields over the full name", () => {
    const m = mapMetaLead([f("full_name", "Wrong Name"), f("first_name", "Arun"), f("last_name", "Kumar Das")]);
    expect(m).toMatchObject({ firstName: "Arun", lastName: "Kumar Das", phone: null, email: null });
  });

  it("keeps a goal answer it can't place in the note", () => {
    const m = mapMetaLead([f("full_name", "Asha"), f("your_goal", "Yoga retreat")]);
    expect(m).toMatchObject({ firstName: "Asha", lastName: "", goal: null, note: "your goal: Yoga retreat" });
  });

  it("spots leads from Meta's testing tool", () => {
    expect(mapMetaLead([f("full_name", "<test lead: dummy data for full_name>")]).test).toBe(true);
  });

  it("reads consent from a ticked custom disclaimer", () => {
    expect(mapMetaLead([f("full_name", "A B")], [{ checkbox_key: "c1", is_checked: "1" }]).consent).toBe(true);
    expect(mapMetaLead([f("full_name", "A B")], [{ checkbox_key: "c1", is_checked: "" }]).consent).toBe(false);
  });

  it("reads the WhatsApp agreement from a ticked WhatsApp disclaimer or a yes to a WhatsApp question", () => {
    expect(mapMetaLead([], [{ checkbox_key: "whatsapp_ok", is_checked: "1" }]).whatsapp).toBe(true);
    expect(mapMetaLead([], [{ checkbox_key: "WhatsApp_Updates", is_checked: true }]).whatsapp).toBe(true);
    expect(mapMetaLead([], [{ checkbox_key: "whatsapp_ok", is_checked: "" }]).whatsapp).toBe(false);
    const asked = mapMetaLead([f("full_name", "A B"), f("can_we_whatsapp_you", "Yes")]);
    expect(asked.whatsapp).toBe(true);
    expect(asked.note).toBeNull();
    expect(mapMetaLead([f("whatsapp_updates?", "checked")]).whatsapp).toBe(true);
    expect(mapMetaLead([f("can_we_whatsapp_you", "No")])).toMatchObject({ whatsapp: false, note: "can we whatsapp you: No" });
  });

  it("a checked terms box is consent for offers, not WhatsApp", () => {
    expect(mapMetaLead([], [{ checkbox_key: "terms", is_checked: "1" }])).toMatchObject({ consent: true, whatsapp: false });
    expect(mapMetaLead([f("phone_number", "+911234567890")]).whatsapp).toBe(false);
  });
});

describe("nextRetryAt", () => {
  const t = new Date("2026-12-13T10:00:00Z");
  const plus = (min: number) => new Date(t.getTime() + min * 60_000);
  it("backs off 1, 5, 30, 120, 360 minutes", () => {
    expect(nextRetryAt(0, t, t)).toEqual(plus(1));
    expect(nextRetryAt(1, t, t)).toEqual(plus(5));
    expect(nextRetryAt(4, t, plus(10))).toEqual(plus(370));
  });
  it("gives up after five attempts or a day after receipt", () => {
    expect(nextRetryAt(5, t, t)).toBeNull();
    expect(nextRetryAt(1, t, plus(25 * 60))).toBeNull();
  });
});

describe("Meta error and money rules", () => {
  it("treats token and permission errors as needing a reconnect", () => {
    expect(isAuthError(190)).toBe(true);
    expect(isAuthError(10)).toBe(true);
    expect(isAuthError(200)).toBe(true);
    expect(isAuthError(4)).toBe(false);
  });
  it("converts Meta's decimal spend to minor units", () => {
    expect(moneyFromMeta("1234.565")).toBe(123457);
    expect(moneyFromMeta("0")).toBe(0);
    expect(moneyFromMeta("12")).toBe(1200);
  });
  it("sends every stage except Lost", () => {
    expect(META_EVENT_FOR_STAGE.JOINED).toBe("joined");
    expect(META_EVENT_FOR_STAGE.NEW).toBe("lead");
    expect(META_EVENT_FOR_STAGE.LOST).toBeUndefined();
  });
});

describe("Meta settings", () => {
  const key = () => randomBytes(32).toString("base64");
  const base = {
    NODE_ENV: "test",
    APP_URL: "http://localhost:3000",
    DATABASE_URL: "postgresql://gym_app:pw@localhost:5432/gym_saas",
    MIGRATION_DATABASE_URL: "postgresql://postgres:pw@localhost:5432/gym_saas",
    AUTH_SECRET: "x".repeat(40),
    ENCRYPTION_KEYS: `1:${key()}`,
    ENCRYPTION_ACTIVE_KEY_VERSION: "1",
    BLIND_INDEX_KEY: key(),
    MOBILE_SECRET: key(),
    EMAIL_FROM: "GymPilot <no-reply@example.com>",
  };
  it("needs all of them or none", () => {
    expect(() => parseEnv(base)).not.toThrow();
    try {
      parseEnv({ ...base, META_APP_ID: "1234567890" });
      expect.unreachable();
    } catch (error) {
      const issues = (error as EnvValidationError).issues.join("\n");
      expect(issues).toContain("META_APP_SECRET");
      expect(issues).toContain("META_LOGIN_CONFIG_ID");
      expect(issues).toContain("META_WEBHOOK_VERIFY_TOKEN");
    }
    const all = { ...base, META_APP_ID: "1234567890", META_APP_SECRET: "s".repeat(32), META_LOGIN_CONFIG_ID: "9876543210", META_WEBHOOK_VERIFY_TOKEN: "v".repeat(24) };
    expect(parseEnv(all).META_GRAPH_VERSION).toBe("v25.0");
  });
});
