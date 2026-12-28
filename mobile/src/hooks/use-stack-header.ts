import { useBrand } from "./use-brand";
import { PAGE_BG } from "@/lib/palette";

/** Stack screen options: a gym-coloured header that flows into the screen's BandTail. */
export function useStackHeader() {
  const { brand, onBrand } = useBrand();
  return {
    headerStyle: { backgroundColor: brand },
    headerTintColor: onBrand,
    headerShadowVisible: false,
    headerTitleStyle: { fontWeight: "700" as const },
    headerBackButtonDisplayMode: "minimal" as const,
    contentStyle: { backgroundColor: PAGE_BG },
  };
}
