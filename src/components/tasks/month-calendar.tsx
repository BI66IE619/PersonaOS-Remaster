"use client";

import { useRef, useState } from "react";
import {
  addEvent,
  removeEvent,
  updateEvent,
} from "@/lib/tasks";
import {
  categoryColor,
  categoryLabel,
} from "@/lib/categories";
import {
  addDays,
  addMonths,
  daysBetween,
  monthLabel,
  monthMatrix,
  relativeDayLabel,
  timeLabel,
  weekStart,
} from "@/lib/dates";
import { EventForm, draftFromEvent, emptyDraft, toMin, type EventDraft } from "@/components/tasks/event-form";
import type { CalEvent } from "@/lib/types-tasks";
import { EmptyState } from "@/components/empty-state";

const DOW = ["M", "T", "W", "T", "F", "S", "S"] as const;
const DOW_FULL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MAX_DOTS = 3;

function rangeLabel(e: CalEvent) {
  if (e.startMin === null) return "All day";
  if (e.durationMin === null) return timeLabel(e.startMin);
  return `${timeLabel(e.startMin)} – ${timeLabel(e.startMin + e.durationMin)}`;
}

/** Screen readers get the category names, since the dots are colour only. */
function categorySummary(list: CalEvent[]): string {
  const names = [...new Set(list.map((e) => categoryLabel(e.category)))];
  return names.join(", ");
}

export function MonthCalendar({
  events,
  today,
  month,
  onMonthChange,
  selected,
  onSelect,
}: {
  events: CalEvent[];
  today: string;
  month: string;
  onMonthChange: (m: string) => void;
  selected: string;
  onSelect: (d: string) => void;
}) {
  const [draft, setDraft] = useState<EventDraft>(() => emptyDraft(selected));
  const [editing, setEditing] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const matrix = monthMatrix(month);
  const byDate = new Map<string, CalEvent[]>();
  for (const e of events) {
    const list = byDate.get(e.date);
    if (list) list.push(e);
    else byDate.set(e.date, [e]);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => (a.startMin ?? -1) - (b.startMin ?? -1));
  }

  const dayEvents = byDate.get(selected) ?? [];
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart(selected), i));
  const edited = editing ? events.find((e) => e.id === editing) : undefined;
  /* The day list drives which day the inline form writes to, so the draft's own
     date is overridden here rather than kept in sync on every selection. */
  const formDraft: EventDraft = { ...draft, date: selected };

  const reset = () => {
    setDraft(emptyDraft(selected));
    setEditing(null);
  };

  const submit = () => {
    const value = formDraft.title.trim();
    if (!value) return;
    const startMin = toMin(formDraft.time);
    const payload = {
      title: value,
      date: selected,
      startMin,
      /* Any length, in minutes, rather than a short list of presets. The form
         collects it as hours + minutes; a zero-length event is nudged to one
         minute rather than stored as a point in time. */
      durationMin: startMin === null ? null : Math.max(1, formDraft.duration),
      /* The location rides in the event's otherwise-unused note column, so it
         syncs with the rest of the event and needs no new column. */
      note: formDraft.location.trim(),
      category: formDraft.category,
    };
    if (edited) updateEvent(edited.id, payload);
    else addEvent(payload);
    reset();
  };

  return (
    <div className="panel flex flex-col p-5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onMonthChange(addMonths(month, -1))}
          aria-label="Previous month"
          className="num rounded-lg border border-hairline px-2.5 py-1 text-sm text-ink-2 transition-colors hover:bg-white/[0.07]"
        >
          &lsaquo;
        </button>
        <span className="num text-sm font-medium">{monthLabel(month)}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onMonthChange(today.slice(0, 7))}
            className="rounded-lg border border-hairline px-2.5 py-1 text-[11px] text-ink-3 transition-colors hover:bg-white/[0.07]"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onMonthChange(addMonths(month, 1))}
            aria-label="Next month"
            className="num rounded-lg border border-hairline px-2.5 py-1 text-sm text-ink-2 transition-colors hover:bg-white/[0.07]"
          >
            &rsaquo;
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1">
        {DOW.map((d, i) => (
          <div key={i} className="label-xs pb-1 text-center text-ink-3" aria-hidden>
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {matrix.flat().map((day) => {
          const inMonth = day.startsWith(month);
          const isToday = day === today;
          const isSel = day === selected;
          const dots = byDate.get(day) ?? [];
          return (
            <button
              key={day}
              type="button"
              onClick={() => onSelect(day)}
              aria-label={`${relativeDayLabel(day, today)}, ${dots.length} ${dots.length === 1 ? "event" : "events"}${dots.length ? `: ${categorySummary(dots)}` : ""}`}
              aria-pressed={isSel}
              className="flex h-12 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] transition-colors lg:h-14"
              style={{
                borderColor: isSel ? "#ffffff2b" : "transparent",
                background: isSel ? "#ffffff14" : "transparent",
                color: inMonth ? "var(--color-ink-2)" : "var(--color-ink-3)",
                opacity: inMonth ? 1 : 0.4,
                boxShadow: isToday && !isSel ? "inset 0 0 0 1px #ffffff26" : undefined,
              }}
            >
              <span
                className="num leading-none"
                style={{
                  color: isToday ? "var(--color-ink)" : undefined,
                  fontWeight: isToday ? 600 : 400,
                }}
              >
                {Number(day.slice(8))}
              </span>
              <span className="flex h-1.5 items-center gap-[3px]">
                {dots.slice(0, MAX_DOTS).map((e) => (
                  <span
                    key={e.id}
                    className="h-1 w-1 rounded-full"
                    style={{ background: categoryColor(e.category) }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1">
        {week.map((day) => {
          const isToday = day === today;
          const isSel = day === selected;
          const dots = byDate.get(day) ?? [];
          return (
            <button
              key={day}
              type="button"
              onClick={() => {
                onSelect(day);
                if (!day.startsWith(month)) onMonthChange(day.slice(0, 7));
              }}
              aria-label={`${DOW_FULL[week.indexOf(day)]}${dots.length ? `, ${dots.length} ${dots.length === 1 ? "event" : "events"}: ${categorySummary(dots)}` : ""}`}
              aria-pressed={isSel}
              className="flex flex-col items-center gap-1 rounded-lg py-1.5 transition-colors"
              style={{ background: isSel ? "#ffffff17" : "transparent" }}
            >
              <span className="text-[10px] text-ink-3" aria-hidden>
                {DOW[week.indexOf(day)]}
              </span>
              <span
                className="num text-xs"
                style={{ color: isToday ? "var(--color-ink)" : "var(--color-ink-2)" }}
              >
                {Number(day.slice(8))}
              </span>
              <span
                className="h-1 w-1 rounded-full"
                style={{ background: dots.length ? categoryColor(dots[0].category) : "transparent" }}
              />
            </button>
          );
        })}
      </div>

      <div className="hairline-t mt-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="label-xs">{relativeDayLabel(selected, today)}</span>
          <span className="num text-[10px] text-ink-3">
            {selected === today ? "" : `${daysBetween(today, selected) > 0 ? "in" : ""} ${Math.abs(daysBetween(today, selected))}d`}
          </span>
        </div>

        {dayEvents.length ? (
          <ul className="mt-3 space-y-1.5">
            {dayEvents.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between gap-3 rounded-md border border-hairline bg-white/[0.04] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: categoryColor(e.category) }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm">{e.title}</div>
                    <div className="num text-[11px] text-ink-3">
                      {rangeLabel(e)} · {categoryLabel(e.category)}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(e.id);
                      setDraft(draftFromEvent(e));
                    }}
                    className="rounded px-1.5 py-0.5 text-[11px] text-ink-3 transition-colors hover:text-ink-2"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => removeEvent(e.id)}
                    aria-label={`Delete "${e.title}"`}
                    className="rounded px-1.5 py-0.5 text-[11px] text-ink-3 transition-colors hover:text-[var(--color-low)]"
                  >
                    &#10005;
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          /* The form that fills this is directly underneath, so the way out is a
             pointer at it rather than a link back to this same screen. */
          <EmptyState
            title="Nothing on this day."
            detail="Add anything with a time and it shows up here, under the day you put it on. It does not have to be today."
            action={{ label: "Add the first one", onClick: () => field.current?.focus() }}
          />
        )}

        <EventForm
          draft={formDraft}
          onChange={setDraft}
          onSubmit={submit}
          submitLabel={edited ? "Update" : "Add"}
          onCancel={edited ? reset : undefined}
          titlePlaceholder={edited ? "Edit event" : "Add an event"}
          titleRef={field}
          className="mt-3"
        />
      </div>
    </div>
  );
}
