import type { LeadGoal, LeadStage, PreferredTime } from "./marketing";

/**
 * Meta connect rules shared by the server and the apps (docs/MARKETING_META.md): which lead stages
 * are sent to Meta, how a lead-ad form maps onto a lead, retry timing and Meta's error codes.
 */

export type MetaEventName = "lead" | "contacted" | "trial_booked" | "trial_visited" | "joined";

/** Lost is never sent (Meta has no "undo"). */
export const META_EVENT_FOR_STAGE: Partial<Record<LeadStage, MetaEventName>> = {
  NEW: "lead",
  CONTACTED: "contacted",
  TRIAL_BOOKED: "trial_booked",
  TRIAL_VISITED: "trial_visited",
  JOINED: "joined",
};

export type MetaFieldData = { name: string; values: string[] }[];
export type MetaDisclaimer = { checkbox_key: string; is_checked: string | boolean };

export type MappedMetaLead = {
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  goal: LeadGoal | null;
  preferredTime: PreferredTime | null;
  consent: boolean;
  /** Agreed to WhatsApp messages: a ticked disclaimer or a yes to a question about WhatsApp (follow-ups part 2). */
  whatsapp: boolean;
  note: string | null;
  test: boolean;
};

const STANDARD = new Set(["full_name", "first_name", "last_name", "phone_number", "email"]);

const GOAL_WORDS: [RegExp, LeadGoal][] = [
  [/weight|fat|slim|lose|loss/i, "WEIGHT_LOSS"],
  [/muscle|strength|bulk|gain/i, "MUSCLE_GAIN"],
  [/sport|athlet/i, "SPORT"],
  [/fitness|health|fit\b|stamina/i, "GENERAL_FITNESS"],
];
const TIME_WORDS: [RegExp, PreferredTime][] = [
  [/morning|\bam\b/i, "MORNING"],
  [/afternoon|noon/i, "AFTERNOON"],
  [/evening|night|\bpm\b/i, "EVENING"],
];

const WHATSAPP = /whatsapp/i;
const YES = /^(yes|true|checked|1)$/i;
const ticked = (v: string | boolean) => v === true || v === "1" || v === "true";

const clip = (s: string, n: number) => s.trim().slice(0, n);
const label = (name: string) => name.replace(/[_?]+/g, " ").replace(/\s+/g, " ").trim();
const match = <T>(words: [RegExp, T][], answer: string): T | null => words.find(([re]) => re.test(answer))?.[1] ?? null;

/** A Meta lead-ad form's answers as a GymPilot lead. Unplaced answers go into the note. */
export function mapMetaLead(fields: MetaFieldData, disclaimers: MetaDisclaimer[] = []): MappedMetaLead {
  const get = (n: string) => fields.find((x) => x.name === n)?.values.find((v) => v.trim())?.trim() ?? null;
  let firstName = get("first_name");
  let lastName = get("last_name");
  if (!firstName) {
    const full = get("full_name") ?? "";
    const at = full.indexOf(" ");
    firstName = at < 0 ? full : full.slice(0, at);
    lastName = lastName ?? (at < 0 ? "" : full.slice(at + 1));
  }
  let goal: LeadGoal | null = null;
  let preferredTime: PreferredTime | null = null;
  const notes: string[] = [];
  let whatsapp = disclaimers.some((d) => WHATSAPP.test(d.checkbox_key) && ticked(d.is_checked));
  for (const field of fields) {
    if (STANDARD.has(field.name)) continue;
    const answer = field.values.filter((v) => v.trim()).join(", ");
    if (!answer) continue;
    // A yes to "Can we WhatsApp you?" is the agreement itself; any other answer stays in the note.
    if (WHATSAPP.test(field.name) && field.values.some((v) => YES.test(v.trim()))) {
      whatsapp = true;
      continue;
    }
    if (!goal && /goal|aim|want|looking/i.test(field.name) && (goal = match(GOAL_WORDS, answer))) continue;
    if (!preferredTime && /time|when|slot|call/i.test(field.name) && (preferredTime = match(TIME_WORDS, answer))) continue;
    notes.push(`${label(field.name)}: ${answer}`);
  }
  const test = fields.some((x) => x.values.some((v) => v.trim().toLowerCase().startsWith("<test lead")));
  return {
    firstName: clip(firstName || "Meta lead", 60),
    lastName: clip(lastName ?? "", 60),
    phone: get("phone_number"),
    email: get("email")?.slice(0, 200) ?? null,
    goal,
    preferredTime,
    consent: disclaimers.some((d) => ticked(d.is_checked)),
    whatsapp,
    note: notes.length ? notes.join("\n").slice(0, 1000) : null,
    test,
  };
}

const BACKOFF_MINUTES = [1, 5, 30, 120, 360];
const GIVE_UP_AFTER_MS = 24 * 3_600_000;

/** When to try a failed Meta call again, or null to give up (5 attempts, or a day after receipt). */
export function nextRetryAt(attempts: number, receivedAt: Date, now: Date): Date | null {
  if (attempts >= BACKOFF_MINUTES.length) return null;
  if (now.getTime() - receivedAt.getTime() > GIVE_UP_AFTER_MS) return null;
  return new Date(now.getTime() + BACKOFF_MINUTES[attempts] * 60_000);
}

/** Meta error codes meaning the token or permission is gone: the gym must reconnect. */
export function isAuthError(code: number): boolean {
  return code === 190 || code === 10 || code === 102 || (code >= 200 && code <= 299);
}

/** Meta's decimal money string ("1234.56") in minor units, rounded half up. */
export function moneyFromMeta(value: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100 + 1e-7);
}

/** Stage events older than this are never sent (Meta accepts up to 7 days). */
export const META_EVENT_MAX_AGE_DAYS = 6;
export const META_IMPORT_DAYS = 30;
