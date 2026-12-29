/**
 * A member's referral code: the letters of their first name (upper case, up to 6) and their
 * member number, e.g. PRIYA42. Member numbers are unique per gym, so the code needs no column.
 * Only A-Z count, exactly as app_join_form_submit() compares them in SQL.
 */

const NAME_LETTERS = 6;

export function referralCode(firstName: string, memberNumber: number): string {
  const letters = firstName.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, NAME_LETTERS);
  return `${letters || "GYM"}${memberNumber}`;
}

/** The name part and member number of a code, or null when it can't be one. */
export function parseReferralCode(code: string): { name: string; memberNumber: number } | null {
  const match = /^([A-Z]{1,6})(\d{1,9})$/.exec(code.trim().toUpperCase());
  if (!match) return null;
  const memberNumber = Number(match[2]);
  return memberNumber > 0 ? { name: match[1], memberNumber } : null;
}
