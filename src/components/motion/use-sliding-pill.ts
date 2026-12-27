"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

export type Pill = { x: number; y: number; w: number; h: number };

/**
 * Places an indicator behind the active item of a row (dock, hub tabs, filter chips) so it can
 * slide between items, also across wrapped lines. Items must sit in one positioned container
 * (their offsetParent).
 * Re-measures when the row or an item changes size and once the web font has loaded, so the pill
 * never sits off its item.
 */
export function useSlidingPill(activeKey: string | null) {
  const items = useRef(new Map<string, HTMLElement>());
  const [pill, setPill] = useState<Pill | null>(null);

  const measure = useCallback(() => {
    const el = activeKey ? items.current.get(activeKey) : undefined;
    const next = el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null;
    setPill((prev) => (prev && next && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next));
  }, [activeKey]);

  useLayoutEffect(() => {
    measure();
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    const el = activeKey ? items.current.get(activeKey) : undefined;
    if (!el?.parentElement || typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
      };
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el.parentElement);
    items.current.forEach((item) => observer.observe(item));
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [activeKey, measure]);

  const register = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) items.current.set(key, el);
      else items.current.delete(key);
    },
    []
  );

  return { register, pill };
}
