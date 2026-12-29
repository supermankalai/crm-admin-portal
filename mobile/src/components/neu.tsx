import { createContext, useContext, type ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import { useTheme } from "@/lib/theme";
import { NEU } from "@/lib/tokens";

/**
 * The soft surface of the Home screens (Dashboard, the trainer's Schedule, member Home). Inside it,
 * cards and header buttons are raised from the page colour and wells, bars and pills are pressed
 * into it (see NEU in lib/tokens). Other screens keep their flat cards.
 */
const NeuContext = createContext(false);

export function NeuSurface({ children }: { children: ReactNode }) {
  return <NeuContext.Provider value>{children}</NeuContext.Provider>;
}

/** True on a Home screen's soft surface. */
export function useNeu() {
  return useContext(NeuContext);
}

/** The page colour raised: `small` for buttons, chips and little tiles. */
export function useRaisedStyle(size: "md" | "small" = "md"): ViewStyle {
  const t = useTheme();
  const n = NEU[t.name];
  return { backgroundColor: t.page, borderWidth: 1, borderColor: n.rim, boxShadow: size === "small" ? n.raisedSmall : n.raised };
}

/** Pressed into the surface: tracks, wells, the chosen tab. */
export function useWellStyle(): ViewStyle {
  const t = useTheme();
  return { backgroundColor: t.subtle, boxShadow: NEU[t.name].inset };
}

/** A pressed-in well (a progress track, an image slot, a code box). */
export function Well({ children, className = "", style, testID }: { children?: ReactNode; className?: string; style?: ViewStyle; testID?: string }) {
  const well = useWellStyle();
  return (
    <View testID={testID} className={className} style={[well, style]}>
      {children}
    </View>
  );
}
