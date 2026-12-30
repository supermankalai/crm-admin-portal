import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  WA_CATEGORY,
  WA_DEFAULT_BODY,
  WA_LEAD_KINDS,
  checkBody,
  classifyWaError,
  fillParams,
  inQuietHours,
  isStopWord,
  notAfterFor,
  renderBody,
  templateName,
  toMetaBody,
  fromMetaBody,
  hideInviteLink,
  waMessageReason,
  waRetryAt,
} from "@/domain/whatsapp";
import { EnvValidationError, parseEnv } from "@/server/env";

const t = new Date("2027-01-05T06:00:00.000Z");

describe("wording", () => {
  it("refuses short wording with many details, as Meta does", () => {
    expect(checkBody("PAYMENT", "Hi {name}, we received {amount} at {gym} on {paid_on}. Thank you!").errors).toContain("Add more words: Meta refuses short messages with many details.");
    expect(checkBody("PAYMENT", WA_DEFAULT_BODY.PAYMENT).errors).toEqual([]);
  });

  it("turns {x} into Meta's {{x}}", () => {
    const body = toMetaBody(WA_DEFAULT_BODY.PAYMENT);
    expect(body).toContain("{{amount}}");
    expect(body).toContain("{{paid_on}}");
    expect(body).not.toMatch(/(^|[^{])\{amount\}/);
  });

  it("reads Meta's {{x}} wording back as {x}", () => {
    expect(fromMetaBody(toMetaBody(WA_DEFAULT_BODY.PAYMENT))).toBe(WA_DEFAULT_BODY.PAYMENT);
    expect(fromMetaBody(null)).toBeNull();
  });

  it("allows only the kind's placeholders", () => {
    const r = checkBody("WELCOME", "Hi {name}, your {plan} starts soon. Welcome!");
    expect(r.errors.join(" ")).toContain("{plan}");
  });

  it("refuses a placeholder at the start or end, and very short wording", () => {
    expect(checkBody("WELCOME", "{name}, welcome to the gym!").errors.length).toBeGreaterThan(0);
    expect(checkBody("WELCOME", "Welcome to the gym {name}").errors.length).toBeGreaterThan(0);
    expect(checkBody("WELCOME", "Hi there.").errors.length).toBeGreaterThan(0);
    expect(checkBody("WELCOME", "x".repeat(1025)).errors.length).toBeGreaterThan(0);
  });

  it("warns about offer words without refusing", () => {
    const r = checkBody("EXPIRING", "Hi {name}, 20% off if you renew at {gym} today.");
    expect(r.errors).toEqual([]);
    expect(r.offerWarning).toBe(true);
    expect(checkBody("EXPIRING", WA_DEFAULT_BODY.EXPIRING)).toEqual({ errors: [], offerWarning: false });
  });

  it("accepts every default", () => {
    for (const kind of ["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT"] as const) expect(checkBody(kind, WA_DEFAULT_BODY[kind]).errors).toEqual([]);
  });

  it("fills every placeholder, a dash when empty", () => {
    expect(fillParams("PAYMENT", { name: "Priya", gym: "RunAndFit", amount: "₹3,000" })).toEqual([
      { name: "name", value: "Priya" },
      { name: "gym", value: "RunAndFit" },
      { name: "amount", value: "₹3,000" },
      { name: "paid_on", value: "-" },
    ]);
  });

  it("renders the wording for previews and history", () => {
    expect(renderBody("Hi {name}, welcome to {gym}!", { name: "Priya", gym: "RunAndFit" })).toBe("Hi Priya, welcome to RunAndFit!");
    expect(renderBody("Hi {name}!", {})).toBe("Hi -!");
  });

  it("names versions", () => {
    expect(templateName("EXPIRED", 3)).toBe("gp_expired_3");
    expect(templateName("WELCOME", 1)).toBe("gp_welcome_1");
  });
});

describe("timing", () => {
  it("keeps quiet hours", () => {
    expect(inQuietHours("WELCOME", 7)).toBe(true);
    expect(inQuietHours("WELCOME", 8)).toBe(false);
    expect(inQuietHours("WELCOME", 20)).toBe(false);
    expect(inQuietHours("WELCOME", 21)).toBe(true);
    expect(inQuietHours("EXPIRING", 8)).toBe(true);
    expect(inQuietHours("EXPIRING", 19)).toBe(false);
    expect(inQuietHours("EXPIRED", 20)).toBe(true);
  });

  it("drops waiting messages when they're no longer useful", () => {
    expect(notAfterFor("WELCOME", t, null, "Asia/Kolkata").getTime()).toBe(t.getTime() + 48 * 3_600_000);
    expect(notAfterFor("PAYMENT", t, null, "Asia/Kolkata").getTime()).toBe(t.getTime() + 48 * 3_600_000);
    expect(notAfterFor("EXPIRING", t, "2027-01-10", "Asia/Kolkata").toISOString()).toBe("2027-01-10T18:29:59.999Z");
    expect(notAfterFor("EXPIRED", t, "2027-01-04", "Asia/Kolkata").getTime()).toBe(t.getTime() + 72 * 3_600_000);
  });

  it("backs off retries", () => {
    expect(waRetryAt(0, t).getTime() - t.getTime()).toBe(60_000);
    expect(waRetryAt(1, t).getTime() - t.getTime()).toBe(5 * 60_000);
    expect(waRetryAt(4, t).getTime() - t.getTime()).toBe(360 * 60_000);
    expect(waRetryAt(9, t).getTime() - t.getTime()).toBe(360 * 60_000);
  });
});

describe("Meta errors and replies", () => {
  it("classifies error codes", () => {
    expect(classifyWaError(131042)).toBe("payment");
    expect(classifyWaError(190)).toBe("auth");
    expect(classifyWaError(200)).toBe("auth");
    expect(classifyWaError(130429)).toBe("rate");
    expect(classifyWaError(4)).toBe("rate");
    expect(classifyWaError(131026)).toBe("permanent");
    expect(classifyWaError(132015)).toBe("template");
    expect(classifyWaError(null)).toBe("retry");
    expect(classifyWaError(500)).toBe("retry");
  });

  it("recognises STOP", () => {
    expect(isStopWord(" stop ")).toBe(true);
    expect(isStopWord("Stop all")).toBe(true);
    expect(isStopWord("UNSUBSCRIBE")).toBe(true);
    expect(isStopWord("please stop calling")).toBe(false);
  });
});

describe("settings", () => {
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
  it("checks the WhatsApp configuration id", () => {
    try {
      parseEnv({ ...base, META_WA_CONFIG_ID: "abc" });
      expect.unreachable();
    } catch (error) {
      expect((error as EnvValidationError).issues.join("\n")).toContain("META_WA_CONFIG_ID");
    }
    expect(parseEnv({ ...base, META_WA_CONFIG_ID: "1158085773794405" }).META_WA_CONFIG_ID).toBe("1158085773794405");
  });
});

describe("waMessageReason", () => {
  it("explains why a message failed, from Meta's error code or GymPilot's reason", () => {
    expect(waMessageReason("FAILED", "meta", 131026)).toBe("The number isn't on WhatsApp, or can't receive messages right now.");
    expect(waMessageReason("FAILED", "permanent", 131026)).toBe("The number isn't on WhatsApp, or can't receive messages right now.");
    expect(waMessageReason("FAILED", "meta", 131042)).toBe("No payment method in Meta's WhatsApp Manager.");
    expect(waMessageReason("FAILED", "unknown_result", null)).toBe("GymPilot couldn't tell whether Meta received it, so it wasn't sent again.");
    expect(waMessageReason("FAILED", "template", 132001)).toBe("Meta paused or removed this message's wording.");
    expect(waMessageReason("FAILED", "retry", 500)).toBe("Meta didn't accept it after several tries (error 500).");
    expect(waMessageReason("FAILED", "meta", 135000)).toBe("Meta refused it (error 135000).");
  });

  it("explains why a message was cancelled or dropped", () => {
    expect(waMessageReason("CANCELLED", "opted_out", null)).toBe("The client replied STOP.");
    expect(waMessageReason("CANCELLED", "renewed", null)).toBe("The membership was renewed.");
    expect(waMessageReason("CANCELLED", "switched_off", null)).toBe("This message was switched off.");
    expect(waMessageReason("CANCELLED", "no_consent", null)).toBe("The client hasn't agreed to WhatsApp messages.");
    expect(waMessageReason("EXPIRED", "too_late", null)).toBe("It couldn't go out in time, so it was dropped.");
    expect(waMessageReason("CANCELLED", "something_new", null)).toBeNull();
  });

  it("says nothing for messages on their way or delivered", () => {
    for (const status of ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"]) expect(waMessageReason(status, null, null)).toBeNull();
  });
});

describe("lead messages (follow-ups part 2)", () => {
  it("has the seven lead kinds with their wording and category", () => {
    expect(WA_LEAD_KINDS).toEqual(["LEAD_FIRST", "LEAD_REMINDER_1", "LEAD_REMINDER_2", "TRIAL_BOOKED", "TRIAL_TOMORROW", "TRIAL_AFTER", "TRIAL_MISSED"]);
    expect(WA_DEFAULT_BODY.LEAD_FIRST).toBe("Hi {name}, thanks for asking about {gym}! Your first workout here is free. Reply to this message and we will help you pick a day.");
    expect(WA_CATEGORY.TRIAL_BOOKED).toBe("UTILITY");
    expect(WA_CATEGORY.LEAD_REMINDER_2).toBe("MARKETING");
    expect(WA_CATEGORY.WELCOME).toBe("UTILITY");
    expect(templateName("LEAD_REMINDER_1", 2)).toBe("gp_lead_reminder_1_2");
  });

  it("every lead default passes checkBody and fills only its placeholders", () => {
    for (const k of WA_LEAD_KINDS) expect(checkBody(k, WA_DEFAULT_BODY[k]).errors).toEqual([]);
    expect(fillParams("TRIAL_BOOKED", { name: "Priya", gym: "G", date: "Wed 31 Dec" }).map((p) => p.name)).toEqual(["name", "gym", "date"]);
  });

  it("lead kinds keep the 08:00-21:00 window", () => {
    expect(inQuietHours("TRIAL_TOMORROW", 7)).toBe(true);
    expect(inQuietHours("TRIAL_TOMORROW", 20)).toBe(false);
    expect(inQuietHours("LEAD_FIRST", 21)).toBe(true);
  });
});

describe("app invite message (Auto WhatsApp)", () => {
  const link = "https://gympilot.aatralx.com/app/invite/" + "x".repeat(43);

  it("carries the whole invite link to Meta, not the usual 60 characters", () => {
    expect(fillParams("APP_INVITE", { name: "Priya", gym: "G", link })).toEqual([
      { name: "name", value: "Priya" },
      { name: "gym", value: "G" },
      { name: "link", value: link },
    ]);
  });

  it("has default wording Meta accepts, sent as a utility message", () => {
    expect(checkBody("APP_INVITE", WA_DEFAULT_BODY.APP_INVITE).errors).toEqual([]);
    expect(WA_DEFAULT_BODY.APP_INVITE).toContain("{link}");
    expect(WA_CATEGORY.APP_INVITE).toBe("UTILITY");
  });

  it("keeps the link out of what staff see in the message history", () => {
    const shown = renderBody(WA_DEFAULT_BODY.APP_INVITE, hideInviteLink({ name: "Priya", gym: "G", link }));
    expect(shown).not.toContain(link);
    expect(shown).toContain("Priya");
    expect(hideInviteLink({ name: "Priya", gym: "G" })).toEqual({ name: "Priya", gym: "G" });
  });
});
