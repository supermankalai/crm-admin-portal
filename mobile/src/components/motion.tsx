import { forwardRef, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type TextStyle, type View, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { Text } from "./text";

/**
 * The app's few deliberate movements. Each plays once per app session (not on every visit or
 * refresh), none slows a tap down, and all are skipped when the phone asks for reduced motion.
 */

/** False when the phone's reduce-motion setting is on. */
export function useMotionAllowed(): boolean {
  return !useReducedMotion();
}

const counted = new Set<string>();
const entered = new Map<string, number>();

/** Forget what has played (tests only). */
export function __resetMotionForTests() {
  counted.clear();
  entered.clear();
}

const COUNT_MS = 600;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * A number that counts up to `value` the first time it is shown in a session (about 600 ms).
 * Screen readers always hear the real value.
 */
export function CountUp({ value, format, playKey, className, style }: { value: number; format: (n: number) => string; playKey: string; className?: string; style?: StyleProp<TextStyle> }) {
  const allowed = useMotionAllowed();
  const [play] = useState(() => allowed && !counted.has(playKey));
  const [shown, setShown] = useState(play ? 0 : value);
  const done = useRef(!play);

  useEffect(() => {
    if (done.current) {
      setShown(value);
      return;
    }
    counted.add(playKey);
    let frame = 0;
    // The animation clock, not the wall clock: it keeps running when the date is pinned.
    const start = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / COUNT_MS);
      setShown(value * easeOutCubic(t));
      if (t < 1) frame = requestAnimationFrame(tick);
      else done.current = true;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      done.current = true;
    };
  }, [value, playKey]);

  return (
    <Text accessibilityLabel={format(value)} className={className} style={style}>
      {format(shown)}
    </Text>
  );
}

/** Blocks that mount within this long of the first one with the same key enter together. */
const ENTRANCE_WINDOW_MS = 1000;

/**
 * The first-load entrance (Dashboard and member Home): the block rises 8 px and fades in, 40 ms
 * after the one before it. Revisits show it in place.
 */
export function Entrance({ index, playKey, children, testID }: { index: number; playKey: string; children: ReactNode; testID?: string }) {
  const allowed = useMotionAllowed();
  const [play] = useState(() => {
    const now = Date.now();
    const first = entered.get(playKey) ?? now;
    if (!entered.has(playKey)) entered.set(playKey, now);
    return allowed && now - first < ENTRANCE_WINDOW_MS;
  });
  const progress = useSharedValue(play ? 0 : 1);
  useEffect(() => {
    if (play) progress.set(withDelay(index * 40, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })));
  }, [play, index, progress]);
  const animated = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * 8 }] }));
  return (
    <Animated.View testID={testID} style={play ? animated : undefined}>
      {children}
    </Animated.View>
  );
}

/**
 * NativeWind styles the Pressable inside the animated wrapper, never the wrapper itself. NativeWind
 * merges a component's style list into one object, and Reanimated swaps any style object that
 * carries an animated-style handle for the animated values alone: registered on the wrapper, the
 * press handle was merged in and the button lost its background, row layout and padding on phones
 * (tests/press-scale-style.test.tsx). This way Reanimated sees the handle as its own list entry.
 */
const StyledPressable = forwardRef<View, PressableProps & { className?: string }>(function StyledPressable(props, ref) {
  return <Pressable ref={ref} {...props} />;
});
const AnimatedPressable = Animated.createAnimatedComponent(StyledPressable);

const PRESS = { duration: 140, dampingRatio: 1 } as const;

/** A Pressable that sinks to 97% while pressed (cards, rows, buttons). */
export function PressScale({ style, onPressIn, onPressOut, children, ...props }: Omit<PressableProps, "style" | "children"> & { className?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const allowed = useMotionAllowed();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      style={[style, animated]}
      onPressIn={(e) => {
        if (allowed) scale.set(withSpring(0.97, PRESS));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (allowed) scale.set(withSpring(1, PRESS));
        onPressOut?.(e);
      }}
    >
      {children}
    </AnimatedPressable>
  );
}
