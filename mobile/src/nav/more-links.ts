import type { Href, useRouter } from "expo-router";

/**
 * Opens a screen inside the More tab from another tab (Home's Studio card, shop, announcements,
 * notifications). `withAnchor` puts the More menu underneath it, so back goes to the menu and the
 * More tab doesn't get stuck on that screen.
 */
export function openInMore(router: Pick<ReturnType<typeof useRouter>, "push">, href: Href) {
  router.push(href, { withAnchor: true });
}
