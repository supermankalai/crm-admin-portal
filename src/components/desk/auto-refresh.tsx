"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-fetches the Desk's server data every `seconds` while the tab is visible, and straight
 *  away when someone comes back to a tab that has gone stale. Renders nothing. */
export function AutoRefresh({ seconds = 90 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      last = Date.now();
      router.refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, seconds * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= seconds * 1000) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);

  return null;
}
