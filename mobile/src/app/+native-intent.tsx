/**
 * System links into the app. The payment page (docs/ONLINE_PAYMENTS.md) sends the browser back to
 * fitcrm://pay-return: the renew sheet is already waiting for it, so the app stays where it is. If the
 * phone had closed the app meanwhile, open it at the start (the home screen refreshes the plan).
 * Every other link is routed as usual.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (/^(fitcrm:\/\/|\/)?pay-return(\?|\/|$)/.test(path)) return initial ? "/" : null;
    return path;
  } catch {
    return path;
  }
}
