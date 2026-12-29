import type { ReactNode } from "react";

/**
 * The one page heading used across the app, on a single row: the title, then `toolbar` (the page's
 * own controls, such as a week picker or filters), then `actions` on the right. `description` is a
 * short line under it; section pages leave it out so their content starts higher.
 */
export function PageHeader({
  title,
  description,
  toolbar,
  actions,
}: {
  title: string;
  description?: string;
  toolbar?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="type-title">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
