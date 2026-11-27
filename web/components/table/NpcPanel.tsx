"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { loadSrdMonsters, searchMonsters, type NpcRecord, type StatBlock } from "@/lib/monsters";
import { StatBlockView } from "./StatBlockView";

type Props = {
  sessionId: string;
  npcs: NpcRecord[];
  canPlace: boolean;
  onPlace: (npc: NpcRecord) => void;
  onError: (message: string) => void;
};

// GM only. NPC stat blocks come from the SRD; the server validates each one.
export function NpcPanel({ sessionId, npcs, canPlace, onPlace, onError }: Props) {
  const [monsters, setMonsters] = useState<StatBlock[] | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSrdMonsters()
      .then((list) => {
        if (!cancelled) setMonsters(list);
      })
      .catch((err: unknown) => {
        console.error("Could not load SRD monsters", { message: err instanceof Error ? err.message : String(err) });
        if (!cancelled) onError("Could not load the SRD monster list.");
      });
    return () => {
      cancelled = true;
    };
  }, [onError]);

  async function add(block: StatBlock) {
    setBusy(true);
    try {
      await api(`/api/sessions/${sessionId}/npcs`, { method: "POST", body: JSON.stringify({ block }) });
      setQuery("");
      onError("");
    } catch (err) {
      console.error("Could not add an NPC", { name: block.name, err });
      onError(err instanceof ApiError ? err.message : "Could not add that NPC.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(npc: NpcRecord) {
    if (!window.confirm(`Remove ${npc.name}? Tokens already placed keep their HP.`)) return;
    try {
      await api(`/api/sessions/${sessionId}/npcs/${npc.id}`, { method: "DELETE" });
      onError("");
    } catch (err) {
      console.error("Could not remove an NPC", { npcId: npc.id, err });
      onError(err instanceof ApiError ? err.message : "Could not remove that NPC.");
    }
  }

  const results = monsters ? searchMonsters(monsters, query) : [];

  return (
    <div>
      <h2 className="mb-2 font-medium">NPCs</h2>
      <input
        className="field-input w-full"
        placeholder={monsters ? "Search SRD monsters" : "Loading monsters…"}
        value={query}
        disabled={!monsters}
        onChange={(event) => setQuery(event.target.value)}
      />
      {results.length > 0 ? (
        <ul className="surface mt-1 max-h-48 overflow-y-auto p-1 text-sm">
          {results.map((monster) => (
            <li key={monster.name} className="flex items-center justify-between gap-2 py-0.5">
              <span className="truncate">
                {monster.name} <span className="text-[var(--ink-dim)]">CR {monster.cr || "?"}</span>
              </span>
              <button type="button" className="btn" disabled={busy} onClick={() => void add(monster)}>
                Add
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {npcs.length === 0 ? <p className="mt-2 text-sm text-[var(--ink-dim)]">No NPCs yet. Players never see this list.</p> : null}
      {npcs.map((npc) => (
        <div key={npc.id} className="mt-2 border-b border-[var(--hairline)] pb-2 text-sm">
          <div className="flex items-center gap-2">
            <button type="button" className="min-w-0 flex-1 truncate text-left font-medium" onClick={() => setOpen(open === npc.id ? null : npc.id)}>
              {npc.name}
              {npc.block ? <span className="text-[var(--ink-dim)]"> · AC {npc.block.ac} · HP {npc.block.hp}</span> : null}
            </button>
            {canPlace && npc.block ? (
              <button type="button" className="btn" onClick={() => onPlace(npc)}>
                Place
              </button>
            ) : null}
            <button type="button" className="btn" aria-label={`Remove ${npc.name}`} onClick={() => void remove(npc)}>
              ×
            </button>
          </div>
          {open === npc.id && npc.block ? (
            <div className="mt-1">
              <StatBlockView block={npc.block} />
            </div>
          ) : null}
          {!npc.block ? <p className="text-[var(--danger)]">This stat block could not be read.</p> : null}
        </div>
      ))}
    </div>
  );
}
