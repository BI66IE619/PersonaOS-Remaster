"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { addEvent, removeEvent, updateEvent } from "@/lib/tasks";
import { categoryColor, categoryLabel } from "@/lib/categories";
import { addDays, timeLabel, weekStart } from "@/lib/dates";
import { solid } from "@/lib/theme";
import {
  draftFromEvent,
  emptyDraft,
  EventForm,
  toMin,
  type EventDraft,
} from "@/components/tasks/event-form";
import type { CalEvent } from "@/lib/types-tasks";

const HOUR_PX = 52;
const SNAP_MIN = 30;
const GRID_H = 24 * HOUR_PX;
const GRID_COLS = "56px repeat(7, minmax(0, 1fr))";
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

function hourLabel(h: number) {
  if (h === 0) return "";
  return `${h % 12 || 12}${h < 12 ? " AM" : " PM"}`;
}

function rangeLabel(e: CalEvent) {
  if (e.startMin === null) return "All day";
  if (e.durationMin === null) return timeLabel(e.startMin);
  return `${timeLabel(e.startMin)} – ${timeLabel(e.startMin + e.durationMin)}`;
}

function weekRangeLabel(days: string[]) {
  const fmt = (d: string) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${d}T12:00:00Z`),
    );
  return `${fmt(days[0])} – ${fmt(days[6])}, ${days[0].slice(0, 4)}`;
}

function currentMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function minuteFromY(clientY: number, el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const raw = ((clientY - rect.top) / HOUR_PX) * 60;
  const snapped = Math.round(raw / SNAP_MIN) * SNAP_MIN;
  return Math.max(0, Math.min(24 * 60 - SNAP_MIN, snapped));
}

type Placed = { event: CalEvent; lane: number; lanes: number };

/** Overlapping events share their column side by side rather than hiding behind one another. */
function layoutDay(list: CalEvent[]): Placed[] {
  const timed = list
    .filter((e) => e.startMin !== null)
    .sort((a, b) => (a.startMin as number) - (b.startMin as number));
  const laneEnds: number[] = [];
  const laneOf = new Map<string, number>();
  for (const e of timed) {
    const start = e.startMin as number;
    const end = start + Math.max(e.durationMin ?? SNAP_MIN, SNAP_MIN);
    let lane = laneEnds.findIndex((le) => le <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    laneOf.set(e.id, lane);
  }
  const lanes = Math.max(1, laneEnds.length);
  return timed.map((event) => ({ event, lane: laneOf.get(event.id) ?? 0, lanes }));
}

function EventEditor({
  editing,
  draft,
  onChange,
  onSubmit,
  onCancel,
  onDelete,
}: {
  editing: boolean;
  draft: EventDraft;
  onChange: (next: EventDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
      style={solid.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={editing ? "Edit event" : "Add event"}
    >
      <div className="w-full max-w-lg p-5" style={solid.card}>
        <div className="flex items-center justify-between gap-3">
          <span className="label-xs">{editing ? "Edit event" : "Add event"}</span>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.07] hover:text-ink"
          >
            <X size={15} aria-hidden />
          </button>
        </div>
        <div className="mt-3">
          <EventForm
            draft={draft}
            onChange={onChange}
            onSubmit={onSubmit}
            submitLabel={editing ? "Update" : "Add"}
            onCancel={onCancel}
            titlePlaceholder={editing ? "Edit event" : "Add an event"}
            showDate
            autoFocus
          />
        </div>
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="mt-3 text-[11px] text-ink-3 transition-colors hover:text-[var(--color-low)]"
          >
            Delete event
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The week on a time grid.
 *
 * Desktop only: the day columns accept taps for a new event at that day and
 * half-hour, and timed events can be dragged across days and hours. Dragging uses
 * native HTML drag-and-drop, so it is mouse-driven by design — touch keeps the
 * month view, where there is no drag to confuse scrolling.
 */
export function WeekCalendar({
  events,
  today,
  anchor,
  onAnchorChange,
}: {
  events: CalEvent[];
  today: string;
  /** Any day inside the week being shown; navigation moves it by seven days. */
  anchor: string;
  onAnchorChange: (day: string) => void;
}) {
  const monday = weekStart(anchor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const currentWeek = monday === weekStart(today);

  const [editor, setEditor] = useState<{ id: string | null; draft: EventDraft } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ day: string; minute: number } | null>(null);
  const [nowMin, setNowMin] = useState(() => currentMinutes());
  const scrollRef = useRef<HTMLDivElement>(null);

  /* Start the day around morning rather than at midnight. */
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = 7 * HOUR_PX;
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNowMin(currentMinutes()), 60_000);
    return () => clearInterval(t);
  }, []);

  const byDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of events) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [events]);

  const openAdd = (date: string, startMin: number | null) => {
    setEditor({ id: null, draft: emptyDraft(date, startMin) });
  };

  const openEdit = (event: CalEvent) => {
    setEditor({ id: event.id, draft: draftFromEvent(event) });
  };

  const submitEditor = () => {
    if (!editor) return;
    const title = editor.draft.title.trim();
    if (!title) return;
    const startMin = toMin(editor.draft.time);
    const payload = {
      title,
      date: editor.draft.date,
      startMin,
      durationMin: startMin === null ? null : Math.max(1, editor.draft.duration),
      note: editor.draft.location.trim(),
      category: editor.draft.category,
    };
    if (editor.id) updateEvent(editor.id, payload);
    else addEvent(payload);
    setEditor(null);
  };

  const deleteEditing = () => {
    if (editor?.id) removeEvent(editor.id);
    setEditor(null);
  };

  const onDropDay = (day: string, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragging;
    const ev = events.find((x) => x.id === id);
    if (ev) updateEvent(ev.id, { date: day, startMin: minuteFromY(e.clientY, e.currentTarget) });
    setDragging(null);
    setDropTarget(null);
  };

  return (
    <>
      <div className="panel flex flex-col p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center rounded-lg border border-hairline bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => onAnchorChange(addDays(anchor, -7))}
                aria-label="Previous week"
                className="grid h-7 w-7 place-items-center rounded-md text-ink-2 transition-colors hover:bg-white/[0.08] hover:text-ink"
              >
                <ChevronLeft size={15} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onAnchorChange(addDays(anchor, 7))}
                aria-label="Next week"
                className="grid h-7 w-7 place-items-center rounded-md text-ink-2 transition-colors hover:bg-white/[0.08] hover:text-ink"
              >
                <ChevronRight size={15} aria-hidden />
              </button>
            </div>
            <span className="num text-sm font-medium tracking-tight">{weekRangeLabel(days)}</span>
            {currentWeek ? null : (
              <button
                type="button"
                onClick={() => onAnchorChange(today)}
                className="rounded-lg border border-hairline px-2.5 py-1 text-[11px] text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink-2"
              >
                This week
              </button>
            )}
          </div>
          {/* Works for any day, including days outside the displayed week via the date field. */}
          <button
            type="button"
            onClick={() => openAdd(today, null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-raised px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:bg-inset"
          >
            <Plus size={13} aria-hidden />
            Add event
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border border-hairline bg-white/[0.015]">
          {/* day headers */}
          <div className="grid border-b border-hairline" style={{ gridTemplateColumns: GRID_COLS }}>
            <div aria-hidden />
            {days.map((d, i) => {
              const isToday = d === today;
              return (
                <div key={d} className="flex flex-col items-center gap-1.5 py-2.5">
                  <span className="text-[10px] font-medium tracking-[0.12em] text-ink-3 uppercase">
                    {DAY_LABELS[i]}
                  </span>
                  <span
                    className="num grid h-7 w-7 place-items-center rounded-full text-[13px]"
                    style={
                      isToday
                        ? { background: "#ffffff14", color: "var(--color-ink)", fontWeight: 600 }
                        : { color: "var(--color-ink-2)" }
                    }
                  >
                    {Number(d.slice(8))}
                  </span>
                </div>
              );
            })}
          </div>

          {/* all-day strip */}
          <div className="grid border-b border-hairline" style={{ gridTemplateColumns: GRID_COLS }}>
            <div className="pr-2.5 pt-1.5 text-right text-[10px] text-ink-3">All day</div>
            {days.map((d) => {
              const allDay = (byDate.get(d) ?? []).filter((e) => e.startMin === null);
              return (
                <div
                  key={d}
                  onClick={() => openAdd(d, null)}
                  title="Add an all-day event"
                  className="min-h-[32px] cursor-pointer space-y-1 border-l border-hairline p-1 transition-colors hover:bg-white/[0.02]"
                >
                  {allDay.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openEdit(e);
                      }}
                      aria-label={`${e.title}, All day, ${categoryLabel(e.category)}`}
                      title={`${e.title} · All day${e.note ? ` · ${e.note}` : ""}`}
                      className="block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight font-medium transition-[filter] hover:brightness-110"
                      style={{
                        background: `${categoryColor(e.category)}24`,
                        borderLeft: `2px solid ${categoryColor(e.category)}`,
                        color: "var(--color-ink)",
                      }}
                    >
                      {e.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>

          {/* time grid */}
          <div
            ref={scrollRef}
            className="week-scroll overflow-y-auto"
            style={{ height: "clamp(420px, 58vh, 620px)" }}
          >
            <div
              className="relative grid"
              style={{
                gridTemplateColumns: GRID_COLS,
                height: GRID_H,
                backgroundImage: [
                  `repeating-linear-gradient(to bottom, #ffffff12 0px, #ffffff12 1px, transparent 1px, transparent ${HOUR_PX}px)`,
                  `repeating-linear-gradient(to bottom, #ffffff07 0px, #ffffff07 1px, transparent 1px, transparent ${HOUR_PX / 2}px)`,
                ].join(", "),
              }}
            >
              <div className="relative" aria-hidden>
                {Array.from({ length: 24 }, (_, h) => (
                  <span
                    key={h}
                    className="num absolute right-2.5 -translate-y-1/2 text-[10px] text-ink-3"
                    style={{ top: h * HOUR_PX }}
                  >
                    {hourLabel(h)}
                  </span>
                ))}
              </div>

              {days.map((day) => {
                const placed = layoutDay(byDate.get(day) ?? []);
                const isToday = day === today;
                const isDropDay = dropTarget?.day === day;
                return (
                  <div
                    key={day}
                    className="relative cursor-pointer border-l border-hairline transition-colors hover:bg-white/[0.018]"
                    style={isToday ? { background: "rgba(255,255,255,0.022)" } : undefined}
                    onClick={(e) => openAdd(day, minuteFromY(e.clientY, e.currentTarget))}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const minute = minuteFromY(e.clientY, e.currentTarget);
                      if (!dropTarget || dropTarget.day !== day || dropTarget.minute !== minute) {
                        setDropTarget({ day, minute });
                      }
                    }}
                    onDrop={(e) => onDropDay(day, e)}
                  >
                    {isToday ? (
                      <div
                        className="pointer-events-none absolute inset-x-0 z-20"
                        style={{ top: (nowMin / 60) * HOUR_PX }}
                      >
                        <div style={{ height: 1.5, background: "var(--color-accent)" }} />
                        <div
                          className="absolute -left-[3px] rounded-full"
                          style={{
                            top: -2.25,
                            width: 6,
                            height: 6,
                            background: "var(--color-accent)",
                          }}
                        />
                      </div>
                    ) : null}

                    {isDropDay && dropTarget ? (
                      <div
                        className="pointer-events-none absolute inset-0 z-0 bg-white/[0.02]"
                        aria-hidden
                      />
                    ) : null}

                    {isDropDay && dropTarget ? (
                      <div
                        className="pointer-events-none absolute inset-x-0 z-30"
                        style={{ top: (dropTarget.minute / 60) * HOUR_PX }}
                      >
                        <div
                          className="rounded-full"
                          style={{ height: 2, background: "var(--color-accent)" }}
                        />
                        <span
                          className="num absolute -top-[18px] left-1.5 rounded-md px-1.5 py-0.5 text-[10px] text-ink"
                          style={{
                            background: "var(--color-raised)",
                            border: "1px solid var(--color-hairline-strong)",
                          }}
                        >
                          {timeLabel(dropTarget.minute)}
                        </span>
                      </div>
                    ) : null}

                    {placed.map(({ event, lane, lanes }) => {
                      const start = event.startMin as number;
                      const top = (start / 60) * HOUR_PX;
                      const rawHeight = Math.max(
                        (Math.max(event.durationMin ?? SNAP_MIN, SNAP_MIN) / 60) * HOUR_PX,
                        20,
                      );
                      /* Two pixels of inset top and bottom so consecutive events
                         read as separate blocks instead of one tall bar. */
                      const displayHeight = Math.max(
                        Math.min(rawHeight, GRID_H - top) - 4,
                        18,
                      );
                      const isDragging = dragging === event.id;
                      const color = categoryColor(event.category);
                      /* Short blocks lose their vertical padding so a tiny event's
                         single line does not get clipped. */
                      const compact = displayHeight < 24;
                      return (
                        <button
                          key={event.id}
                          type="button"
                          draggable
                          data-no-press
                          onDragStart={(e) => {
                            e.stopPropagation();
                            setDragging(event.id);
                            e.dataTransfer.setData("text/plain", event.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setDropTarget(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(event);
                          }}
                          aria-label={`${event.title}, ${rangeLabel(event)}, ${categoryLabel(event.category)}`}
                          title={`${event.title} · ${rangeLabel(event)}${event.note ? ` · ${event.note}` : ""}`}
                          className={`absolute z-10 cursor-grab overflow-hidden rounded-md text-left transition-[filter,opacity] select-none hover:brightness-110 active:cursor-grabbing ${
                            compact ? "px-2 py-0" : "px-2 py-1"
                          }`}
                          style={{
                            top: top + 2,
                            height: displayHeight,
                            left: `calc(${(lane / lanes) * 100}% + 3px)`,
                            width: `calc(${(1 / lanes) * 100}% - 6px)`,
                            background: `${color}24`,
                            borderLeft: `2.5px solid ${color}`,
                            color: "var(--color-ink)",
                            opacity: isDragging ? 0.35 : 1,
                          }}
                        >
                          <span className="block truncate text-[11px] leading-[1.2] font-medium">
                            {event.title}
                          </span>
                          {displayHeight >= 36 ? (
                            <span className="num mt-0.5 block truncate text-[10px] leading-[1.2] text-ink-2">
                              {timeLabel(start)}
                            </span>
                          ) : null}
                          {displayHeight >= 72 && event.note ? (
                            <span className="mt-0.5 block truncate text-[10px] leading-[1.2] text-ink-3">
                              {event.note}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <p className="mt-3 text-[10px] text-ink-3">
          Click a time or the all-day row to add · Drag events to move · “Add event” works for any
          day
        </p>
      </div>

      {editor ? (
        <EventEditor
          editing={editor.id !== null}
          draft={editor.draft}
          onChange={(draft) => setEditor((cur) => (cur ? { ...cur, draft } : cur))}
          onSubmit={submitEditor}
          onCancel={() => setEditor(null)}
          onDelete={editor.id ? deleteEditing : undefined}
        />
      ) : null}
    </>
  );
}
