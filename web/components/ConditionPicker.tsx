"use client";

import { useState } from "react";
import {
  CONDITION_NAMES,
  conditionNote,
  readConditions,
  type ConditionName,
} from "@/lib/conditions";

export function ConditionPicker({
  value,
  disabled,
  onToggle,
  onExhaustion,
  onRemoveOther,
}: {
  value: string;
  disabled: boolean;
  onToggle: (name: ConditionName) => void;
  onExhaustion: (level: number) => void;
  onRemoveOther: (token: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { active, other } = readConditions(value);
  const selected = new Set(active.map((entry) => entry.name));
  const exhaustion = active.find((entry) => entry.name === "Exhaustion");

  return (
    <div className="mx-auto mt-3 w-fit max-w-full text-center">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">
          Conditions
        </span>
        {active.map((entry) => {
          const label = entry.name === "Exhaustion" ? `Exhaustion ${entry.level}` : entry.name;
          return (
            <span key={entry.name} className="inline-flex items-center gap-1 border border-[var(--hairline)] bg-[var(--bg-raised)] px-2 py-0.5 text-sm">
              {label}
              {disabled ? null : (
                <button type="button" className="text-[var(--ink-dim)] hover:text-[var(--danger)]" aria-label={`Remove ${label}`} onClick={() => onToggle(entry.name)}>
                  ×
                </button>
              )}
            </span>
          );
        })}
        {other.map((token) => (
          <span key={token} className="inline-flex items-center gap-1 border border-[var(--hairline)] px-2 py-0.5 text-sm text-[var(--ink-dim)]">
            {token}
            {disabled ? null : (
              <button type="button" className="hover:text-[var(--danger)]" aria-label={`Remove ${token}`} onClick={() => onRemoveOther(token)}>
                ×
              </button>
            )}
          </span>
        ))}
        {disabled ? null : (
          <button type="button" className="btn btn-compact" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
            {open ? "Done" : "Add"}
          </button>
        )}
        {exhaustion && !disabled ? (
          <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-dim)]">
            Level
            <select
              className="bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs px-2 py-1 text-[var(--ink)]"
              aria-label="Exhaustion level"
              value={exhaustion.level}
              onChange={(event) => onExhaustion(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {open && !disabled ? (
        <div className="mt-2 flex flex-wrap justify-center gap-2" role="group" aria-label="Conditions">
          {CONDITION_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              className={`btn btn-compact ${selected.has(name) ? "btn-primary" : ""}`}
              aria-pressed={selected.has(name)}
              title={conditionNote(name)}
              onClick={() => onToggle(name)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
