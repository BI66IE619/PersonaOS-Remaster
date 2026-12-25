"use client";

import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { addPayment, removePayment, togglePayment, updatePayment } from "@/lib/tasks";
import { EmptyState } from "@/components/empty-state";
import { addDays, daysBetween, relativeDayLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { success, tap } from "@/lib/haptics";
import type { Payment } from "@/lib/types-tasks";

const SOON = 14;

type Direction = Payment["direction"];

type Draft = {
  name: string;
  amount: string;
  direction: Direction;
  due: string;
};

type Group = { key: string; label: string; payments: Payment[] };

const parseCents = (input: string): number | null => {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
};

function group(payments: Payment[], today: string): Group[] {
  const open = payments.filter((p) => !p.done);
  const soon = addDays(today, SOON);
  const buckets: Record<string, Payment[]> = {
    past: [],
    today: [],
    tomorrow: [],
    soon: [],
    later: [],
    none: [],
  };
  for (const p of open) {
    if (p.due === null) buckets.none.push(p);
    else if (p.due < today) buckets.past.push(p);
    else if (p.due === today) buckets.today.push(p);
    else if (p.due === addDays(today, 1)) buckets.tomorrow.push(p);
    else if (p.due <= soon) buckets.soon.push(p);
    else buckets.later.push(p);
  }
  const byDue = (a: Payment, b: Payment) =>
    (a.due ?? "9999").localeCompare(b.due ?? "9999");
  for (const k of Object.keys(buckets)) buckets[k].sort(byDue);

  const defs: [string, string][] = [
    ["past", "Past due"],
    ["today", "Today"],
    ["tomorrow", "Tomorrow"],
    ["soon", "Soon"],
    ["later", "Later"],
    ["none", "No due date"],
  ];
  return defs
    .filter(([k]) => buckets[k].length)
    .map(([key, label]) => ({ key, label, payments: buckets[key] }));
}

function AmountInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex items-center rounded-lg border border-hairline bg-white/[0.07] px-2.5 focus-within:border-[var(--color-accent)]">
      <span className="text-sm text-ink-3">$</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={0.01}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0.00"
        aria-label={ariaLabel}
        className="num w-20 min-w-0 bg-transparent px-1.5 py-2 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
      />
    </div>
  );
}

function DirectionToggle({
  value,
  onChange,
}: {
  value: Direction;
  onChange: (d: Direction) => void;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Payment direction">
      {(["in", "out"] as const).map((d) => {
        const on = value === d;
        const label = d === "in" ? "Receiving" : "Making";
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={`Payment direction: ${label}`}
            onClick={() => onChange(d)}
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
              style={{ background: d === "in" ? "var(--color-good)" : "var(--color-ink-3)" }}
            />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Accountability: money coming in and money going out.
 *
 * A small ledger rather than a second task list: every row is a name, an amount
 * and a due date, split by direction. Ticking a row marks it settled and tucks it
 * under the open ones, the same way a done task leaves the working list.
 */
export function PaymentPanel({ payments, today }: { payments: Payment[]; today: string }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState<Direction>("in");
  const [due, setDue] = useState("");
  const [showSettled, setShowSettled] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({
    name: "",
    amount: "",
    direction: "in",
    due: "",
  });
  const field = useRef<HTMLInputElement>(null);

  const settled = payments.filter((p) => p.done);
  const groups = group(payments, today);
  const open = payments.filter((p) => !p.done);
  const incoming = open
    .filter((p) => p.direction === "in")
    .reduce((sum, p) => sum + p.amountCents, 0);
  const outgoing = open
    .filter((p) => p.direction === "out")
    .reduce((sum, p) => sum + p.amountCents, 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    const cents = parseCents(amount);
    if (!value || cents === null) return;
    addPayment({ name: value, amountCents: cents, direction, due: due || null });
    setName("");
    setAmount("");
    setDue("");
    success();
  };

  const startEdit = (p: Payment) => {
    setEditingId(p.id);
    setDraft({
      name: p.name,
      amount: (p.amountCents / 100).toFixed(2),
      direction: p.direction,
      due: p.due ?? "",
    });
  };

  const commitEdit = () => {
    if (!editingId) return;
    const value = draft.name.trim();
    const cents = parseCents(draft.amount);
    if (!value || cents === null) return;
    updatePayment(editingId, {
      name: value,
      amountCents: cents,
      direction: draft.direction,
      due: draft.due || null,
    });
    setEditingId(null);
  };

  const row = (p: Payment) => {
    const editing = editingId === p.id;
    const detail: string[] = [p.direction === "in" ? "Receiving" : "Making"];
    if (p.due) {
      const diff = daysBetween(today, p.due);
      detail.push(
        relativeDayLabel(p.due, today) + (diff < 0 ? ` · ${Math.abs(diff)}d ago` : ""),
      );
    } else {
      detail.push("no due date");
    }
    const amountText = `${p.direction === "in" ? "+" : "−"}${formatMoney(p.amountCents, { dp: 2 })}`;

    return (
      <li key={p.id} className="group flex items-start gap-2.5 py-1.5">
        <input
          type="checkbox"
          checked={p.done}
          onChange={() => {
            if (!p.done) success();
            else tap();
            togglePayment(p.id);
          }}
          disabled={editing}
          aria-label={`Mark "${p.name}" ${p.done ? "open" : "settled"}`}
          className="mt-0.5 h-4 w-4 shrink-0 accent-white disabled:opacity-40"
        />

        {editing ? (
          <div className="min-w-0 flex-1 space-y-1.5">
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingId(null);
                }
              }}
              aria-label="Payment name"
              maxLength={120}
              autoFocus
              className="w-full rounded border border-hairline bg-white/[0.07] px-2 py-1 text-sm text-ink focus:border-[var(--color-accent)] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <AmountInput
                value={draft.amount}
                onChange={(v) => setDraft((d) => ({ ...d, amount: v }))}
                ariaLabel="Payment amount"
              />
              <DirectionToggle
                value={draft.direction}
                onChange={(d) => setDraft((cur) => ({ ...cur, direction: d }))}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={draft.due}
                onChange={(e) => setDraft((d) => ({ ...d, due: e.target.value }))}
                aria-label="Due date"
                className="num rounded border border-hairline bg-white/[0.07] px-2 py-1 text-xs text-ink focus:border-[var(--color-accent)] focus:outline-none"
              />
              {draft.due ? (
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, due: "" }))}
                  className="text-[10px] text-ink-3 transition-colors hover:text-ink-2"
                >
                  Clear date
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={commitEdit}
                disabled={!draft.name.trim() || parseCents(draft.amount) === null}
                className="rounded border border-hairline px-2 py-0.5 text-[10px] text-ink-2 transition-colors hover:border-[var(--color-accent)] disabled:opacity-40"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="text-[10px] text-ink-3 transition-colors hover:text-ink-2"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="break-words text-sm"
                  style={{
                    color: p.done ? "var(--color-ink-3)" : "var(--color-ink-2)",
                    textDecoration: p.done ? "line-through" : undefined,
                  }}
                >
                  {p.name}
                </span>
                <span
                  className="num shrink-0 text-sm"
                  style={{
                    color: p.done
                      ? "var(--color-ink-3)"
                      : p.direction === "in"
                        ? "var(--color-good)"
                        : "var(--color-ink)",
                  }}
                >
                  {amountText}
                </span>
              </div>
              <div className="num text-[11px] text-ink-3">{detail.join(" · ")}</div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => startEdit(p)}
                aria-label={`Edit "${p.name}"`}
                className="rounded px-1 text-ink-3 opacity-100 transition-opacity hover:text-ink-2 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <Pencil size={12} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  tap();
                  removePayment(p.id);
                }}
                aria-label={`Delete "${p.name}"`}
                className="rounded px-1 text-[11px] text-ink-3 opacity-100 transition-opacity hover:text-[var(--color-low)] focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                &#10005;
              </button>
            </div>
          </>
        )}
      </li>
    );
  };

  return (
    <div className="panel flex flex-col p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="label-xs">Accountability</span>
        <span className="num text-[10px] text-ink-3">
          {payments.length ? `${open.length} open` : ""}
        </span>
      </div>

      {incoming > 0 || outgoing > 0 ? (
        <div className="num mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3">
          {incoming > 0 ? (
            <span style={{ color: "var(--color-good)" }}>
              +{formatMoney(incoming, { dp: 2 })} receiving
            </span>
          ) : null}
          {outgoing > 0 ? <span>−{formatMoney(outgoing, { dp: 2 })} making</span> : null}
        </div>
      ) : null}

      <form onSubmit={submit} className="mt-3 space-y-2">
        <div className="flex gap-2">
          <input
            ref={field}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Payment name"
            aria-label="Payment name"
            maxLength={120}
            className="min-w-0 flex-1 rounded-lg border border-hairline bg-white/[0.07] px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
          />
          <AmountInput value={amount} onChange={setAmount} ariaLabel="Payment amount" />
          <button
            type="submit"
            disabled={!name.trim() || parseCents(amount) === null}
            className="shrink-0 rounded-lg border border-hairline-strong bg-raised px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-inset disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <DirectionToggle value={direction} onChange={setDirection} />
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            aria-label="Due date"
            className="num rounded-lg border border-hairline bg-white/[0.07] px-2.5 py-1.5 text-xs text-ink focus:border-[var(--color-accent)] focus:outline-none"
          />
        </div>
      </form>

      {groups.length ? (
        <div className="mt-4 space-y-4">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="label-xs text-ink-3">{g.label}</div>
              <ul className="mt-1">{g.payments.map(row)}</ul>
            </div>
          ))}
        </div>
      ) : settled.length ? (
        <EmptyState
          title="Everything here is settled."
          detail="Nothing is waiting on you. Settled payments stay listed underneath until you hide them."
        />
      ) : (
        <EmptyState
          title="No payments tracked."
          detail="Add money you are receiving or money you are making — a name, an amount, and a due date. Tick one off once it is settled."
          action={{ label: "Add the first one", onClick: () => field.current?.focus() }}
        />
      )}

      {settled.length ? (
        <button
          type="button"
          onClick={() => setShowSettled((s) => !s)}
          aria-expanded={showSettled}
          className="num mt-4 text-[11px] text-ink-3 transition-colors hover:text-ink-2"
        >
          {showSettled ? "Hide" : "Show"} settled ({settled.length})
        </button>
      ) : null}

      {showSettled && settled.length ? <ul className="mt-1">{settled.map(row)}</ul> : null}
    </div>
  );
}
