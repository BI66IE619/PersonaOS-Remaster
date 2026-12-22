"use client";

import { useSyncExternalStore } from "react";
import { CheckInPanel } from "@/components/check-in-panel";
import {
  getServerSnapshot,
  getSnapshot,
  setCheckInHidden,
  subscribe,
} from "@/lib/ui-prefs";

/**
 * Wraps the check-in panel so it can be hidden, and keeps a way back.
 *
 * Hidden collapses the panel into a slim row rather than removing the grid cell,
 * which keeps the sleep panel beside it in the same column and leaves a place to
 * bring the section back from. The preference is device-local and survives reloads.
 */
export function CheckInSection({ today }: { today: string }) {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (prefs.hideCheckIn) {
    return (
      <section
        className="panel flex items-center justify-between gap-3 p-3 lg:col-span-5"
        aria-label="Check-in hidden"
      >
        <span className="text-[11px] text-ink-3">Check-in hidden</span>
        <button
          type="button"
          onClick={() => setCheckInHidden(false)}
          className="rounded-md border border-hairline px-2.5 py-1 text-[11px] text-ink-2 transition-colors hover:border-[var(--color-accent)] hover:text-ink"
        >
          Show
        </button>
      </section>
    );
  }

  return <CheckInPanel key={today} today={today} onHide={() => setCheckInHidden(true)} />;
}
