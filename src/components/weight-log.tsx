"use client";

import { useState, useSyncExternalStore } from "react";
import { Sparkline } from "@/components/sparkline";
import { success, tap } from "@/lib/haptics";
import {
  EMPTY_LOGS,
  getServerSnapshot,
  getSnapshot,
  logWeight,
  logsOf,
  removeWeight,
  subscribe,
} from "@/lib/weight-log";

/* How many recent readings the editable list carries. The trend line covers the
   whole 30-day window; this list is for correcting the last couple of weeks. */
const READINGS_SHOWN = 12;

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/**
 * The daily weight record.
 *
 * A scale that syncs fills most of these automatically (see ScaleWeightBridge), so
 * this panel is mainly the manual fallback and a way to correct a reading. It used
 * to be a week list on a Monday cadence, which no longer fits: the user weighs
 * every day, and the number they care about is today's against the trend.
 */
export function WeightLog({ date }: { date: string }) {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const logs = logsOf(state) ?? EMPTY_LOGS;
  const estimatedMap = state?.estimated ?? {};
  const [input, setInput] = useState("");
  /* A quiet way to correct a past reading — a typo, or a day logged after the
     fact. There is no visible control: the weight itself is the button. */
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const dates = Object.keys(logs).sort();
  const latest = dates[dates.length - 1] ?? null;
  const loggedToday = date in logs;

  const save = () => {
    const lb = Number(input);
    if (!Number.isFinite(lb) || lb <= 0) return;
    logWeight(date, lb);
    setInput("");
    success();
  };

  const startEditLog = (d: string) => {
    setEditingDate(d);
    setEditValue(String(logs[d]));
  };

  const commitEditLog = () => {
    if (!editingDate) return;
    const lb = Number(editValue);
    if (Number.isFinite(lb) && lb > 0) {
      logWeight(editingDate, lb);
      tap();
    }
    setEditingDate(null);
  };

  const points = dates.map((d) => ({ date: d, value: logs[d] }));
  const mean = points.length
    ? points.reduce((sum, p) => sum + p.value, 0) / points.length
    : 0;
  /* Newest first, so today sits at the top of the list to correct if it is off. */
  const recent = [...dates].reverse().slice(0, READINGS_SHOWN);

  return (
    /* Not h-full: the streak box sits under this one in the same column, and a
       full-height box would stretch to the column and leave a gap above it. */
    <div className="panel flex flex-col p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="label-xs">Weight log</span>
        <span
          className="num text-[10px]"
          style={{ color: loggedToday ? "var(--color-ink-2)" : "var(--color-ink-3)" }}
        >
          {loggedToday
            ? "logged today"
            : latest
              ? "not logged today"
              : "no weigh-ins yet"}
        </span>
      </div>

      <p className="mt-2 text-xs text-ink-3">Daily readings — the trend is what matters.</p>

      <div className="mt-4 flex gap-2">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={0.1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          }}
          placeholder={loggedToday ? `${logs[date]} — change?` : "lb"}
          aria-label="Weight in pounds"
          className="num min-w-0 flex-1 rounded-lg border border-hairline bg-white/[0.07] px-3 py-2.5 text-lg text-ink placeholder:text-sm placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
        />
        <button
          type="button"
          onClick={save}
          disabled={!Number(input)}
          className="shrink-0 rounded-lg border border-hairline-strong bg-raised px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-inset disabled:cursor-not-allowed disabled:opacity-40"
        >
          Save
        </button>
      </div>

      {latest !== null && !input ? (
        <button
          type="button"
          onClick={() => setInput(String(logs[latest]))}
          className="num mt-2 self-start text-[11px] text-ink-3 transition-colors hover:text-ink-2"
        >
          Use last · {logs[latest]} lb
        </button>
      ) : null}

      {points.length >= 2 ? (
        <div className="mt-4">
          <Sparkline
            points={points}
            mean={mean}
            color="var(--color-accent-dim)"
            height={34}
            ariaLabel={`Logged weight, ${points.length} readings, latest ${logs[latest]} pounds`}
          />
        </div>
      ) : null}

      <ul className="mt-4 space-y-1.5" aria-label="Recent readings">
        {recent.length ? (
          recent.map((d) => {
            const editing = editingDate === d;
            return (
              <li
                key={d}
                className="flex items-center justify-between gap-3 rounded-md px-1 py-0.5"
              >
                <span className="num text-[11px] text-ink-3">
                  {shortDate(d)}
                  {d === date ? " · today" : ""}
                </span>

                {editing ? (
                  <span className="flex items-center gap-1">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.1}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitEditLog();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setEditingDate(null);
                        }
                      }}
                      aria-label={`Weight for ${shortDate(d)}`}
                      autoFocus
                      className="num w-16 rounded border border-hairline bg-white/[0.07] px-1.5 py-0.5 text-[11px] text-ink focus:border-[var(--color-accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={commitEditLog}
                      className="text-[10px] text-ink-2 transition-colors hover:text-ink"
                    >
                      Save
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => startEditLog(d)}
                    title="Edit"
                    aria-label={`Edit weight for ${shortDate(d)}`}
                    className="num rounded px-1 text-[11px] text-ink-2 transition-colors hover:bg-white/[0.06] hover:text-ink"
                  >
                    {estimatedMap[d] ? "~" : ""}
                    {logs[d]} lb
                    {estimatedMap[d] ? <span className="text-ink-3"> · est</span> : null}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    tap();
                    removeWeight(d);
                  }}
                  aria-label={`Remove weight for ${shortDate(d)}`}
                  className="shrink-0 rounded px-1 text-[11px] text-ink-3 transition-colors hover:text-[var(--color-low)]"
                >
                  ✕
                </button>
              </li>
            );
          })
        ) : (
          <li className="text-[11px] text-ink-3">No readings yet.</li>
        )}
      </ul>
    </div>
  );
}
