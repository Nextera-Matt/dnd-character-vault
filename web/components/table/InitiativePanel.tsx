"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { rollFormula } from "@/lib/dice";
import type { NpcRecord } from "@/lib/monsters";
import { fmtMod } from "@/lib/sheet";
import { initiativeModifier } from "@/lib/table-combat";
import type { EncounterRecord, TokenRecord } from "@/lib/table-types";
import type { CharacterPayload } from "@/lib/types";

type Props = {
  sessionId: string;
  isGm: boolean;
  meId: number;
  encounter: EncounterRecord | null;
  tokens: TokenRecord[];
  npcs: NpcRecord[];
  onError: (message: string) => void;
};

// Sheet initiative for a linked token, the stat block for an NPC, otherwise +0.
async function initiativeBonus(token: TokenRecord, npcs: NpcRecord[]): Promise<number> {
  if (token.characterId != null) {
    const character = await api<CharacterPayload>(`/api/characters/${token.characterId}`);
    return initiativeModifier(character.data.vitals.init);
  }
  const npc = token.npcId == null ? null : npcs.find((item) => item.id === token.npcId);
  return npc?.block ? npc.block.initiative : 0;
}

function rollInitiative(bonus: number) {
  return rollFormula(`1d20${fmtMod(bonus)}`);
}

export function InitiativePanel({ sessionId, isGm, meId, encounter, tokens, npcs, onError }: Props) {
  const [busy, setBusy] = useState(false);

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      onError("");
    } catch (err) {
      console.error(`Initiative: ${label} failed`, err);
      onError(err instanceof ApiError ? err.message : `Could not ${label}.`);
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    run("start the encounter", async () => {
      const entries = await Promise.all(
        tokens.map(async (token) => ({ tokenId: token.id, initiative: rollInitiative(await initiativeBonus(token, npcs)).total })),
      );
      await api(`/api/sessions/${sessionId}/encounter`, { method: "POST", body: JSON.stringify({ entries }) });
    });

  const addToken = (token: TokenRecord) =>
    run("add that token", async () => {
      const initiative = rollInitiative(await initiativeBonus(token, npcs)).total;
      await api(`/api/sessions/${sessionId}/encounter/entries`, {
        method: "POST",
        body: JSON.stringify({ tokenId: token.id, initiative }),
      });
    });

  const rollOwn = (entryId: number, token: TokenRecord) =>
    run("roll initiative", async () => {
      const rolled = rollInitiative(await initiativeBonus(token, npcs));
      await api(`/api/sessions/${sessionId}/encounter/entries/${entryId}`, {
        method: "PATCH",
        body: JSON.stringify({ initiative: rolled.total }),
      });
      await api(`/api/sessions/${sessionId}/rolls`, {
        method: "POST",
        body: JSON.stringify({ label: `${token.name} initiative`, detail: rolled.detail, total: rolled.total, characterId: token.characterId }),
      });
    });

  if (!encounter) {
    if (!isGm) return null;
    return (
      <div>
        <h2 className="mb-2 font-medium">Initiative</h2>
        <button type="button" className="btn w-full" disabled={busy || tokens.length === 0} onClick={() => void start()}>
          Roll initiative for every token
        </button>
      </div>
    );
  }

  const byId = new Map(tokens.map((token) => [token.id, token]));
  const missing = tokens.filter((token) => !encounter.entries.some((entry) => entry.tokenId === token.id));

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-medium">Initiative · round {encounter.round}</h2>
        {isGm ? (
          <div className="flex gap-1">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void run("advance the turn", () => api(`/api/sessions/${sessionId}/encounter/next`, { method: "POST" }))}
            >
              Next
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void run("end the encounter", () => api(`/api/sessions/${sessionId}/encounter`, { method: "DELETE" }))}
            >
              End
            </button>
          </div>
        ) : null}
      </div>
      <ol className="text-sm">
        {encounter.entries.map((entry) => {
          const token = byId.get(entry.tokenId);
          const active = entry.id === encounter.activeEntryId;
          return (
            <li
              key={entry.id}
              className={`flex items-center gap-2 border-b border-[var(--hairline)] py-1 ${active ? "text-[var(--gold)]" : ""}`}
              aria-current={active ? "step" : undefined}
            >
              <span className="w-7 text-right font-[family-name:var(--font-mono)]">{entry.initiative}</span>
              <span className="min-w-0 flex-1 truncate">
                {active ? "▶ " : ""}
                {token?.name ?? "Unknown token"}
                {token?.layer === "gm" ? <span className="text-[var(--ink-dim)]"> (hidden)</span> : null}
              </span>
              {token && token.ownerUserId === meId && !isGm ? (
                <button type="button" className="btn" disabled={busy} onClick={() => void rollOwn(entry.id, token)}>
                  Roll
                </button>
              ) : null}
              {isGm ? (
                <button
                  type="button"
                  className="btn"
                  aria-label={`Remove ${token?.name ?? "entry"} from initiative`}
                  disabled={busy}
                  onClick={() =>
                    void run("remove that entry", () => api(`/api/sessions/${sessionId}/encounter/entries/${entry.id}`, { method: "DELETE" }))
                  }
                >
                  ×
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {isGm && missing.length > 0 ? (
        <select
          className="theme-switch mt-2 w-full"
          value=""
          disabled={busy}
          onChange={(event) => {
            const token = byId.get(Number(event.target.value));
            if (token) void addToken(token);
          }}
        >
          <option value="">Add a token…</option>
          {missing.map((token) => (
            <option key={token.id} value={token.id}>
              {token.name}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
