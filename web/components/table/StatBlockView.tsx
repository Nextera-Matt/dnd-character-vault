"use client";

import { fmtMod, mod } from "@/lib/sheet";
import type { StatBlock, StatEntry } from "@/lib/monsters";

const ABILITY_LABELS = [
  ["str", "Str"],
  ["dex", "Dex"],
  ["con", "Con"],
  ["int", "Int"],
  ["wis", "Wis"],
  ["cha", "Cha"],
] as const;

function Entries({ title, entries }: { title: string; entries: StatEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="mt-2">
      <div className="text-[0.7rem] uppercase tracking-wide text-[var(--ink-dim)]">{title}</div>
      {entries.map((entry, index) => (
        <p key={`${entry.name}-${index}`} className="mt-1">
          {entry.name ? <strong>{entry.name}. </strong> : null}
          {entry.text}
        </p>
      ))}
    </div>
  );
}

/** Read-only stat block for GMs. Text is plain; nothing is rendered as HTML. */
export function StatBlockView({ block }: { block: StatBlock }) {
  return (
    <div className="text-[0.8rem] leading-snug">
      <div className="text-[var(--ink-dim)]">{block.meta}</div>
      <div className="mt-1">
        AC {block.ac} · HP {block.hp}
        {block.hpDice ? ` (${block.hpDice})` : ""} · Init {fmtMod(block.initiative)}
        {block.cr ? ` · CR ${block.cr}` : ""}
      </div>
      {block.speed ? <div>Speed {block.speed}</div> : null}
      <div className="mt-1 grid grid-cols-6 gap-1 text-center">
        {ABILITY_LABELS.map(([key, label]) => (
          <div key={key}>
            <div className="text-[0.65rem] text-[var(--ink-dim)]">{label}</div>
            {block.abilities[key]} ({fmtMod(mod(block.abilities[key]))})
          </div>
        ))}
      </div>
      {block.senses ? <div className="mt-1">Senses {block.senses}</div> : null}
      <Entries title="Traits" entries={block.traits} />
      <Entries title="Actions" entries={block.actions} />
      <Entries title="Bonus actions" entries={block.bonusActions} />
      <Entries title="Reactions" entries={block.reactions} />
      <Entries title="Legendary actions" entries={block.legendary} />
    </div>
  );
}
