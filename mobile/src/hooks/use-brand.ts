import { contrastRatio, deriveBrand, onColor, safeBrand } from "@/lib/colors";
import { useTheme } from "@/lib/theme";
import { useSession } from "./use-session";

/**
 * The selected gym's colour, made readable in the current theme (see deriveBrand):
 * `fill`/`onFill` for buttons, the tab pill and selected controls, `mark` for bars and charts,
 * `accent` for coloured words and links. `base` is the gym's own colour, for the member plan card.
 */
export function useBrand(override?: string | null) {
  const { gym } = useSession();
  const { name } = useTheme();
  const base = safeBrand(override ?? gym?.brandColor);
  const derived = deriveBrand(base, name);
  return {
    base,
    ...derived,
    /** @deprecated Use `fill` (backgrounds) or `base` (plan card). */
    brand: base,
    /** @deprecated Use `onFill`. */
    onBrand: onColor(base),
    /** @deprecated Use `accent`. */
    brandText: contrastRatio(base, "#ffffff") >= 3 ? base : "#18181b",
  };
}
