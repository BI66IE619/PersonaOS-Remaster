"use client";

import { useLinkStatus } from "next/link";

/**
 * A quiet dot for a navigation that is actually waiting.
 *
 * Prefetching makes tab switches instant in production, and useLinkStatus skips
 * its pending phase entirely when the destination is ready — so this stays
 * invisible on the normal path. If a route has not finished prefetching, the CSS
 * delays the dot by 100ms so a merely fast transition cannot flash it.
 */
export function NavPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`nav-hint${pending ? " is-pending" : ""}`} />;
}
