import { FONT_FAMILY } from "@/components/text";
import { useTheme } from "@/lib/theme";

/** Stack screen options: a header on the page colour, flowing into the screen below it. */
export function useStackHeader() {
  const t = useTheme();
  return {
    headerStyle: { backgroundColor: t.page },
    headerTintColor: t.ink,
    headerShadowVisible: false,
    headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: "700" as const },
    headerBackButtonDisplayMode: "minimal" as const,
    contentStyle: { backgroundColor: t.page },
  };
}
