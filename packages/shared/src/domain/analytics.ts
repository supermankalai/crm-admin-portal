import { addDays, diffDays, type DateString } from "./dates";
import { formatMoneyWhole } from "./money";
import { normalisePhone } from "./phone";

/**
 * Analytics rules (design: https://claude.ai/artifact/WjdYaVSKQapbgPCN63P2cZ). Pure functions;
 * the server gathers the numbers.
 */

/** "Likely to leave": stopped coming with the plan ending soon (high), or visits halved (medium). */
export const LEAVING_NO_VISIT_DAYS = 14;
export const LEAVING_ENDS_WITHIN_DAYS = 30;
/** Visits in the 30 days before the last 30 that count as "coming regularly" (about weekly). */
export const LEAVING_REGULAR_VISITS = 4;
/** A member newer than this who hasn't come yet isn't flagged. */
const NEW_MEMBER_DAYS = 14;

export type RiskLevel = "high" | "medium";

export function riskLevel(m: { daysSinceVisit: number | null; endsInDays: number; visitsNow: number; visitsBefore: number; memberForDays?: number }): RiskLevel | null {
  const stopped = m.daysSinceVisit === null ? (m.memberForDays ?? 0) >= NEW_MEMBER_DAYS : m.daysSinceVisit >= LEAVING_NO_VISIT_DAYS;
  if (stopped && m.endsInDays >= 0 && m.endsInDays <= LEAVING_ENDS_WITHIN_DAYS) return "high";
  if (m.visitsBefore >= LEAVING_REGULAR_VISITS && m.visitsNow * 2 <= m.visitsBefore) return "medium";
  return null;
}

/** The WhatsApp "we miss you" message behind the button on Likely to leave. Nothing is sent by itself. */
export function missYouMessage(p: { name: string; phone: string | null; gymName: string }): { text: string; url: string | null } {
  const first = p.name.trim().split(/\s+/)[0] || p.name;
  const text = `Hi ${first}, we've missed you at ${p.gymName}! Is everything okay? Reply here if we can help you get back into your routine.`;
  const n = p.phone ? normalisePhone(p.phone) : null;
  return { text, url: n ? `https://wa.me/${n.slice(1)}?text=${encodeURIComponent(text)}` : null };
}

export function perWeek(visits: number, days: number): number {
  return days > 0 ? (visits / days) * 7 : 0;
}

export const FREQUENCY_BUCKETS = [
  { key: "none", label: "Did not come" },
  { key: "under1", label: "Less than once a week" },
  { key: "1to2", label: "1–2 times a week" },
  { key: "2to3", label: "2–3 times a week" },
  { key: "3plus", label: "3 or more times a week" },
] as const;
export type FrequencyKey = (typeof FREQUENCY_BUCKETS)[number]["key"];

export function frequencyBucket(visits: number, days: number): FrequencyKey {
  if (visits === 0) return "none";
  const w = perWeek(visits, days);
  return w < 1 ? "under1" : w < 2 ? "1to2" : w < 3 ? "2to3" : "3plus";
}

/** Days a "how often" judgement needs: a shorter period says little about visits a week. */
export const FREQUENCY_MIN_DAYS = 7;

/** The period to judge how often members came: the period itself, or the last 7 days to its end when shorter. */
export function frequencyWindow(range: { from: DateString; to: DateString }): { from: DateString; to: DateString } {
  return diffDays(range.from, range.to) + 1 >= FREQUENCY_MIN_DAYS ? range : { from: addDays(range.to, -(FREQUENCY_MIN_DAYS - 1)), to: range.to };
}

/** Whole percent of a part, or null when there's nothing to take a share of. */
export function sharePct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

// ─────────────────────────── "What needs you this week" ───────────────────────────

export type InsightTone = "bad" | "warn" | "idea" | "info" | "good";
export type InsightPage = "leaving" | "visits" | "enquiries" | "classes" | "money" | "members";
export type Insight = { tone: InsightTone; label: string; title: string; text: string; page: InsightPage; cta: string };

export type InsightInput = {
  leavingHigh: number;
  visitsPerWeek: { now: number; before: number };
  /** Members who came less than once a week (or not at all), this 30 days and the 30 before. */
  rareVisitors: { now: number; before: number };
  /** Enquiries by source over the last 90 days. */
  sources: { label: string; enquiries: number; joined: number }[];
  /** Classes full with people waiting, last 30 days. */
  fullClasses: { name: string; when: string; waitlisted: number }[];
  renewalsAhead: { count: number; worthMinor: number; expectedMinor: number | null };
  /** Renewal rate in percent this month and last month (null: nothing ended). */
  renewalRate: { now: number | null; before: number | null };
  currency: string;
};

const LABEL: Record<InsightTone, string> = { bad: "Act now", warn: "Watch", idea: "Idea", info: "Coming up", good: "Good news" };
const make = (tone: InsightTone, title: string, text: string, page: InsightPage, cta: string): Insight => ({ tone, label: LABEL[tone], title, text, page, cta });

/** At most six things worth the owner's attention, most urgent first. Says nothing rather than filler. */
export function buildInsights(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const money = (v: number) => formatMoneyWhole(v, i.currency);
  if (i.leavingHigh > 0) {
    out.push(
      make(
        "bad",
        `${i.leavingHigh} ${i.leavingHigh === 1 ? "member is" : "members are"} likely to leave`,
        `No visit in ${LEAVING_NO_VISIT_DAYS} days or more, and their membership ends within ${LEAVING_ENDS_WITHIN_DAYS} days.`,
        "leaving",
        "See who"
      )
    );
  }
  const { now: vNow, before: vBefore } = i.visitsPerWeek;
  if (vBefore > 0 && vBefore - vNow >= 0.2) {
    const rare = i.rareVisitors.now > i.rareVisitors.before ? `${i.rareVisitors.now} members came less than once a week, up from ${i.rareVisitors.before}.` : `It was ${vBefore.toFixed(1)} in the 30 days before.`;
    out.push(make("warn", `Visits per member fell to ${vNow.toFixed(1)} a week`, rare, "visits", "See visits"));
  }
  const { now: rNow, before: rBefore } = i.renewalRate;
  if (rNow !== null && rBefore !== null && rBefore - rNow >= 5) {
    out.push(make("warn", `Renewal rate fell to ${rNow}%`, `From ${rBefore}% last month. The members page shows which plans renew least.`, "members", "See members"));
  }
  const sized = i.sources.filter((s) => s.enquiries >= 5).map((s) => ({ ...s, rate: (s.joined / s.enquiries) * 100 }));
  if (sized.length >= 2) {
    const best = sized.reduce((a, b) => (b.rate > a.rate ? b : a));
    const worst = sized.reduce((a, b) => (b.rate < a.rate ? b : a));
    if (best.rate - worst.rate >= 20) {
      out.push(
        make(
          "warn",
          `${worst.label} enquiries rarely join`,
          `${worst.joined} of ${worst.enquiries} joined (${Math.round(worst.rate)}%), against ${best.joined} of ${best.enquiries} ${best.label.toLowerCase()} enquiries (${Math.round(best.rate)}%).`,
          "enquiries",
          "See enquiries"
        )
      );
    }
  }
  const full = [...i.fullClasses].sort((a, b) => b.waitlisted - a.waitlisted)[0];
  if (full) {
    out.push(make("idea", `${full.name} (${full.when}) is full, with ${full.waitlisted} on the waitlist`, "A second slot at a nearby time could fill.", "classes", "See classes"));
  }
  if (i.renewalsAhead.count > 0) {
    out.push(
      make(
        "info",
        `${i.renewalsAhead.count} ${i.renewalsAhead.count === 1 ? "membership ends" : "memberships end"} in the next 30 days`,
        `Worth ${money(i.renewalsAhead.worthMinor)} if all renew${i.renewalsAhead.expectedMinor !== null ? `; about ${money(i.renewalsAhead.expectedMinor)} at your renewal rate` : ""}.`,
        "money",
        "See renewals"
      )
    );
  }
  if (rNow !== null && rBefore !== null && rNow - rBefore >= 3) {
    out.push(make("good", `Renewal rate is up to ${rNow}%`, `From ${rBefore}% last month.`, "members", "See members"));
  }
  return out.slice(0, 6);
}

/** Days after a membership ends in which a new one still counts as a renewal (renewal rates). */
export const RENEW_GRACE_DAYS = 14;
