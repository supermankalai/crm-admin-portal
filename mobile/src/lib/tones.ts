import { overColour, readableOn } from "./colors";
import type { Tokens } from "./tokens";

/**
 * Status tones for chips and coloured states. Green, amber and red mean good, attention and a
 * problem; the rest are neutral (colour must mean something). Words always say the state too.
 */
export type Tone = "green" | "sky" | "amber" | "red" | "zinc" | "violet";

const STATUS = { green: "good", amber: "warn", red: "bad" } as const;

/**
 * A tone's chip background, its text, and its solid colour (dots, selected chips). The text is
 * the status colour, nudged darker (Light) or lighter (Dark) where needed so it reads at 4.5:1 on
 * the soft background over a card or the page.
 */
export function toneColours(tone: Tone, t: Tokens): { bg: string; fg: string; solid: string } {
  const status = STATUS[tone as keyof typeof STATUS];
  if (!status) return { bg: t.subtle, fg: t.ink, solid: t.muted };
  const bg = t[`${status}Soft`];
  const fg = [t.card, t.page].reduce((c, under) => readableOn(c, overColour(bg, under)), t[status]);
  return { bg, fg, solid: t[status] };
}
