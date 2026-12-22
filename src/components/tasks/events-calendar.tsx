"use client";

import { useEffect, useState } from "react";
import { MonthCalendar } from "@/components/tasks/month-calendar";
import { WeekCalendar } from "@/components/tasks/week-calendar";
import type { CalEvent } from "@/lib/types-tasks";

/** Matches Tailwind's `lg` breakpoint, where the week view becomes available. */
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

/**
 * The calendar's two views. Month is the default and the only one on a phone;
 * desktop adds a week grid with drag-to-move and click-a-slot adding. The toggle
 * is hidden on mobile and the effective view falls back to month, so resizing or
 * rotating a phone can never strand it on a view it cannot use.
 */
export function EventsCalendar({ events, today }: { events: CalEvent[]; today: string }) {
  const [view, setView] = useState<"month" | "week">("month");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [anchor, setAnchor] = useState(today);
  const isDesktop = useIsDesktop();
  const effectiveView = isDesktop ? view : "month";

  const tab = (active: boolean) =>
    [
      "rounded-md px-3 py-1 text-[11px] transition-colors",
      active ? "bg-white/[0.12] text-ink" : "text-ink-3 hover:text-ink-2",
    ].join(" ");

  return (
    <div className="flex flex-col gap-3">
      {isDesktop ? (
        <div
          className="flex items-center gap-0.5 self-end rounded-lg border border-hairline p-0.5"
          role="group"
          aria-label="Calendar view"
        >
          <button
            type="button"
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
            className={tab(view === "week")}
          >
            Week
          </button>
          <button
            type="button"
            aria-pressed={view === "month"}
            onClick={() => setView("month")}
            className={tab(view === "month")}
          >
            Month
          </button>
        </div>
      ) : null}

      {effectiveView === "week" ? (
        <WeekCalendar
          events={events}
          today={today}
          anchor={anchor}
          onAnchorChange={setAnchor}
        />
      ) : (
        <MonthCalendar
          events={events}
          today={today}
          month={month}
          onMonthChange={setMonth}
          selected={selected}
          onSelect={setSelected}
        />
      )}
    </div>
  );
}
