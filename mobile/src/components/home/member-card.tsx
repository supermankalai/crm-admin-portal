import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import Ionicons from "@expo/vector-icons/Ionicons";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { CountUp, PressScale } from "@/components/motion";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { contrastRatio, deriveBrand, hexToHsl, hslToHex, luminance, onColor, overColour } from "@/lib/colors";
import { errorMessage } from "@/lib/errors";
import { dayLabel, time } from "@/lib/format";
import { useHomeSummary, useMembership } from "@/lib/member-queries";
import { withAlpha } from "@/lib/palette";

/** How far the gradient darkens the gym colour (HSL lightness), at most. */
const DARKEN = 0.18;
/** The soft white highlight in the top-right corner, at its strongest. */
const GLOW = 0.18;
const WHITE = hslToHex(0, 0, 1);

/**
 * The plan card's colours for a gym colour: the text (white or near-black, whichever reads
 * better), the darker end of the gradient (darkened in 0.03 steps up to 0.18, but never so far that
 * the text drops under 4.5:1), and the Renew pill (the text colour) with its label in the gym
 * colour, or a readable shade of it when the gym colour itself is too close to the pill. The
 * corner highlight (`glow`, its white opacity) is softened in 0.02 steps until it no longer lowers
 * the text's contrast below 4.5:1 (or below what the gym colour itself gives, when that is less).
 */
export function planCardColours(base: string): { text: string; end: string; pill: string; pillText: string; glow: number } {
  const text = onColor(base);
  const [h, s, l] = hexToHsl(base);
  let end = base;
  for (let L = l - 0.03; L >= Math.max(l - DARKEN, 0.04) - 1e-9; L -= 0.03) {
    const shade = hslToHex(h, s, L);
    if (contrastRatio(text, shade) < 4.5) break;
    end = shade;
  }
  const pill = text;
  const pillText = contrastRatio(base, pill) >= 4.5 ? base : deriveBrand(base, luminance(pill) > 0.5 ? "light" : "dark").accent;
  const floor = Math.min(4.5, contrastRatio(text, base));
  let glow = GLOW;
  while (glow > 0 && contrastRatio(text, overColour(withAlpha(WHITE, glow), base)) < floor) glow = Math.max(0, Math.round((glow - 0.02) * 100) / 100);
  return { text, end, pill, pillText, glow };
}

/**
 * The one bold, full-colour block on Home: the plan, who it belongs to, days left (counting up the
 * first time in a session), visits this month, the next class, and Renew.
 */
export function MemberCard({ onRenew }: { onRenew: () => void }) {
  const { gym } = useSession();
  const { base } = useBrand();
  const c = planCardColours(base);
  const tz = gym?.timezone ?? "UTC";
  const summary = useHomeSummary();
  // Name and number from the membership query: cached for offline, no 30-second polling (that's for the live card).
  const membership = useMembership();
  const me = membership.data?.member;
  const current = membership.data?.current;
  const s = summary.data;
  const ink = { color: c.text };
  const days = s?.state === "active" && s.daysLeft !== null ? s.daysLeft : null;
  const total = current ? diffDays(current.startDate, current.endDate) + 1 : null;
  const share = days !== null && total ? Math.max(0, Math.min(1, days / total)) : null;

  return (
    <View className="overflow-hidden rounded-[24px]" style={{ backgroundColor: base }}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <LinearGradient id="plan-fill" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={base} />
            <Stop offset="1" stopColor={c.end} />
          </LinearGradient>
          <RadialGradient id="plan-glow" cx="100%" cy="0%" r="65%" fx="100%" fy="0%">
            <Stop offset="0" stopColor="white" stopOpacity={c.glow} />
            <Stop offset="1" stopColor="white" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#plan-fill)" />
        <Rect width="100%" height="100%" fill="url(#plan-glow)" />
      </Svg>

      <View className="gap-4 p-5">
        <View className="gap-0.5">
          <Text numberOfLines={1} style={ink} className="text-[15px] font-bold">
            {s?.planName ?? "Your plan"}
          </Text>
          {me ? (
            <View className="flex-row flex-wrap items-center gap-x-1.5">
              <Text numberOfLines={1} style={ink} className="text-[13px] font-medium">
                {me.name}
              </Text>
              <Text style={ink} className="text-[13px]">
                ·
              </Text>
              <Text style={ink} className="text-[13px] font-medium tabular-nums">
                {me.memberNumber}
              </Text>
            </View>
          ) : null}
        </View>

        {summary.isPending ? (
          <View className="gap-2">
            <View style={{ backgroundColor: withAlpha(c.text, 0.15) }} className="h-14 w-28 rounded-xl" />
            <View style={{ backgroundColor: withAlpha(c.text, 0.15) }} className="h-4 w-40 rounded-md" />
          </View>
        ) : !s ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your plan. Try again" onPress={() => summary.refetch()} className="min-h-11 justify-center">
            <Text style={ink} className="text-base font-medium">
              {errorMessage(summary.error)} Tap to try again.
            </Text>
          </Pressable>
        ) : (
          <View className="gap-4">
            {days !== null ? (
              <View accessible accessibilityLabel={`${days} ${days === 1 ? "day" : "days"} left`}>
                <CountUp value={days} format={(n) => String(Math.round(n))} playKey="home-days" style={ink} className="text-[56px] font-extrabold leading-[60px] tracking-[-1.1px] tabular-nums" />
                <Text style={ink} className="text-[15px] font-semibold">
                  {days === 1 ? "day left" : "days left"}
                </Text>
              </View>
            ) : (
              <Text style={ink} className="text-[28px] font-extrabold leading-[34px]">
                {s.state === "frozen" ? "Frozen" : "No active plan"}
              </Text>
            )}
            {share !== null ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: withAlpha(c.text, 0.25) }} className="h-1.5 overflow-hidden rounded-full">
                <View style={{ width: `${Math.round(share * 100)}%`, backgroundColor: withAlpha(c.text, 0.9) }} className="h-full rounded-full" />
              </View>
            ) : null}
            <View className="gap-1">
              <Text style={ink} className="text-sm font-semibold">{`${s.visitsThisMonth} ${s.visitsThisMonth === 1 ? "visit" : "visits"} this month`}</Text>
              {s.nextClass ? <Text style={ink} className="text-sm">{`Next class: ${s.nextClass.name}, ${dayLabel(s.nextClass.startsAt, tz)} at ${time(s.nextClass.startsAt, tz)}`}</Text> : null}
            </View>
          </View>
        )}

        <PressScale accessibilityRole="button" accessibilityLabel="Renew plan" onPress={onRenew} style={{ backgroundColor: c.pill }} className="min-h-12 flex-row items-center justify-center gap-2 self-start rounded-full px-5">
          <Ionicons name="refresh-outline" size={18} color={c.pillText} />
          <Text style={{ color: c.pillText }} className="text-base font-bold">
            Renew plan
          </Text>
        </PressScale>
      </View>
    </View>
  );
}
