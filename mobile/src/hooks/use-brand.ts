import { contrastRatio, onColor, safeBrand } from "@/lib/colors";
import { useSession } from "./use-session";

/** The selected gym's brand colour and a readable text colour to put on it. */
export function useBrand(override?: string | null) {
  const { gym } = useSession();
  const brand = safeBrand(override ?? gym?.brandColor);
  // The gym colour as text on white, when it is dark enough to read; near-black otherwise.
  const brandText = contrastRatio(brand, "#ffffff") >= 3 ? brand : "#18181b";
  return { brand, onBrand: onColor(brand), brandText };
}
