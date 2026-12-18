"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { refetchOnReconnect } from "@/lib/sse";
import type { NpcRecord } from "@/lib/monsters";
import type { EncounterRecord } from "@/lib/table-types";

function readEvent(ev: Event): Record<string, unknown> | null {
  try {
    return JSON.parse((ev as MessageEvent).data as string) as Record<string, unknown>;
  } catch (err) {
    console.error("Could not read a combat event", err);
    return null;
  }
}

// NPC stat blocks (GMs only) and the running encounter, kept live over the session stream.
export function useTableCombat(sessionId: string | null, isGm: boolean, onError: (message: string) => void) {
  const [npcs, setNpcs] = useState<NpcRecord[]>([]);
  const [encounter, setEncounter] = useState<EncounterRecord | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    function loadSnapshot() {
      const requests: [Promise<{ encounter: EncounterRecord | null }>, Promise<{ npcs: NpcRecord[] }>] = [
        api<{ encounter: EncounterRecord | null }>(`/api/sessions/${sessionId}/encounter`),
        isGm ? api<{ npcs: NpcRecord[] }>(`/api/sessions/${sessionId}/npcs`) : Promise.resolve({ npcs: [] }),
      ];
      return Promise.all(requests)
        .then(([running, stored]) => {
          if (cancelled) return;
          setEncounter(running.encounter);
          setNpcs(stored.npcs || []);
        })
        .catch((err: unknown) => {
          console.error("Could not load NPCs and initiative", err);
          if (!cancelled) onError("Could not load NPCs and initiative.");
        });
    }
    void loadSnapshot();

    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    refetchOnReconnect(source, () => {
      void loadSnapshot();
    });
    source.addEventListener("encounter", (ev) => {
      const message = readEvent(ev);
      if (!message) return;
      setEncounter((message.encounter as EncounterRecord | null) ?? null);
    });
    source.addEventListener("npc", (ev) => {
      const npc = readEvent(ev)?.npc as NpcRecord | undefined;
      if (!npc || typeof npc.id !== "number") return;
      setNpcs((prev) =>
        (prev.some((item) => item.id === npc.id) ? prev.map((item) => (item.id === npc.id ? npc : item)) : [...prev, npc]).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
    });
    source.addEventListener("npc-removed", (ev) => {
      const id = Number(readEvent(ev)?.npcId);
      setNpcs((prev) => prev.filter((item) => item.id !== id));
    });
    // A role change can make this viewer a GM or a player; reload what they may see.
    source.addEventListener("members-changed", () => {
      api<{ encounter: EncounterRecord | null }>(`/api/sessions/${sessionId}/encounter`)
        .then((running) => setEncounter(running.encounter))
        .catch((err: unknown) => console.error("Could not refresh initiative", err));
    });
    return () => {
      cancelled = true;
      source.close();
    };
  }, [sessionId, isGm, onError]);

  return { npcs, encounter };
}
