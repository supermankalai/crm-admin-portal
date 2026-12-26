"use client";

import { useEffect, useRef, useState } from "react";
import { formatMoneyWhole } from "@/domain/money";

/**
 * A figure that rolls to its new value when it changes after mount (the Desk refreshes itself
 * every 90 seconds). The first render shows the real value at once, so nothing counts up from
 * zero on load or flashes during hydration.
 */
export function CountUp({ value, currency }: { value: number; currency?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value) return;
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function tick(t) {
      const p = duration ? Math.min(1, (t - t0) / duration) : 1;
      setShown(Math.round(start + (value - start) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{currency ? formatMoneyWhole(shown, currency) : shown.toLocaleString("en-IN")}</>;
}
