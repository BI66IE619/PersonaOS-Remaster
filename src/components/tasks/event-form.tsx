"use client";

import type { RefObject } from "react";
import { CATEGORIES, type CalCategory } from "@/lib/categories";
import type { CalEvent } from "@/lib/types-tasks";

/** The editable shape of one event, shared by the month form and the week modal. */
export type EventDraft = {
  title: string;
  date: string;
  /** "HH:MM" or "" for all day. */
  time: string;
  /** Minutes. Only meaningful once `time` is set. */
  duration: number;
  location: string;
  category: CalCategory;
};

export const toMin = (hhmm: string): number | null => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

export const toHHMM = (min: number | null): string => {
  if (min === null) return "";
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
};

export function emptyDraft(date: string, startMin: number | null = null): EventDraft {
  return {
    title: "",
    date,
    time: toHHMM(startMin),
    duration: 60,
    location: "",
    category: "other",
  };
}

export function draftFromEvent(e: CalEvent): EventDraft {
  return {
    title: e.title,
    date: e.date,
    time: toHHMM(e.startMin),
    duration: e.durationMin ?? 60,
    location: e.note,
    category: e.category,
  };
}

/**
 * The event fields, used both inline under the month's day list and inside the
 * week view's add/edit dialog. The date field only appears in the dialog, where
 * an event can be placed on a day outside the week currently on screen.
 */
export function EventForm({
  draft,
  onChange,
  onSubmit,
  submitLabel,
  onCancel,
  titlePlaceholder = "Add an event",
  showDate = false,
  autoFocus = false,
  titleRef,
  className = "",
}: {
  draft: EventDraft;
  onChange: (next: EventDraft) => void;
  onSubmit: () => void;
  submitLabel: string;
  onCancel?: () => void;
  titlePlaceholder?: string;
  showDate?: boolean;
  autoFocus?: boolean;
  titleRef?: RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const set = (patch: Partial<EventDraft>) => onChange({ ...draft, ...patch });
  /* An event with no time is an all-day event — either it genuinely lasts the day,
     or the exact time is not known yet. Surfaced as an explicit option so leaving
     the time blank reads as a choice rather than an oversight. */
  const allDay = draft.time === "";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className={className}
    >
      <div className="flex flex-wrap gap-2">
        <input
          ref={titleRef}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder={titlePlaceholder}
          aria-label="Event title"
          autoFocus={autoFocus}
          className="min-w-0 flex-1 rounded-lg border border-hairline bg-white/[0.07] px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
        />
        {showDate ? (
          <input
            type="date"
            value={draft.date}
            onChange={(e) => set({ date: e.target.value })}
            aria-label="Event date"
            className="num rounded-lg border border-hairline bg-white/[0.07] px-2.5 py-2 text-sm text-ink focus:border-[var(--color-accent)] focus:outline-none"
          />
        ) : null}
        <input
          type="time"
          value={draft.time}
          onChange={(e) => set({ time: e.target.value })}
          aria-label="Event time"
          className="num rounded-lg border border-hairline bg-white/[0.07] px-2.5 py-2 text-sm text-ink focus:border-[var(--color-accent)] focus:outline-none"
        />
        <button
          type="button"
          aria-pressed={allDay}
          onClick={() => set({ time: "" })}
          title="No set time — shows all day"
          className={[
            "shrink-0 rounded-lg border px-2.5 py-2 text-[11px] transition-colors",
            allDay
              ? "border-[var(--color-accent-dim)] bg-white/[0.10] text-ink"
              : "border-hairline text-ink-3 hover:border-[var(--color-accent)] hover:text-ink-2",
          ].join(" ")}
        >
          All day
        </button>
        {draft.time ? (
          <div className="flex items-center gap-1" role="group" aria-label="Event duration">
            <input
              type="number"
              min={0}
              max={24}
              value={Math.floor(draft.duration / 60)}
              onChange={(e) => {
                const v = Number(e.target.value);
                const h = Number.isFinite(v) ? Math.max(0, Math.min(24, Math.floor(v))) : 0;
                set({ duration: h * 60 + (draft.duration % 60) });
              }}
              aria-label="Duration hours"
              className="num w-12 rounded-lg border border-hairline bg-white/[0.07] px-2 py-2 text-sm text-ink focus:border-[var(--color-accent)] focus:outline-none"
            />
            <span className="text-[11px] text-ink-3">h</span>
            <input
              type="number"
              min={0}
              max={59}
              step={5}
              value={draft.duration % 60}
              onChange={(e) => {
                const v = Number(e.target.value);
                const m = Number.isFinite(v) ? Math.max(0, Math.min(59, Math.floor(v))) : 0;
                set({ duration: Math.floor(draft.duration / 60) * 60 + m });
              }}
              aria-label="Duration minutes"
              className="num w-12 rounded-lg border border-hairline bg-white/[0.07] px-2 py-2 text-sm text-ink focus:border-[var(--color-accent)] focus:outline-none"
            />
            <span className="text-[11px] text-ink-3">m</span>
          </div>
        ) : null}
        <button
          type="submit"
          disabled={!draft.title.trim()}
          className="shrink-0 rounded-lg border border-hairline-strong bg-raised px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-inset disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="shrink-0 rounded-lg px-2.5 py-2 text-sm text-ink-3 transition-colors hover:text-ink-2"
          >
            Cancel
          </button>
        ) : null}
      </div>

      <input
        value={draft.location}
        onChange={(e) => set({ location: e.target.value })}
        placeholder="Location (optional)"
        aria-label="Location"
        maxLength={200}
        className="mt-2 w-full rounded-lg border border-hairline bg-white/[0.07] px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
      />

      <fieldset className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <legend className="sr-only">Category</legend>
        {CATEGORIES.map((c) => {
          const on = draft.category === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              aria-label={`Category: ${c.label}`}
              onClick={() => set({ category: c.id })}
              className={[
                "flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] transition-colors",
                on
                  ? "border-[var(--color-accent-dim)] bg-white/[0.07] text-ink"
                  : "border-hairline text-ink-3 hover:text-ink-2",
              ].join(" ")}
            >
              <span
                aria-hidden
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: c.color }}
              />
              {c.label}
            </button>
          );
        })}
      </fieldset>
    </form>
  );
}
