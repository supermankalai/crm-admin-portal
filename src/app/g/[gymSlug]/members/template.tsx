import type { ReactNode } from "react";

/** Re-mounted when the open member changes, so the right panel slides in (off under reduced motion). */
export default function MembersTemplate({ children }: { children: ReactNode }) {
  return <div className="animate-panel-in">{children}</div>;
}
