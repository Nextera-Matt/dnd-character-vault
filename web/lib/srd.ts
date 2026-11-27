import { useEffect, useState } from "react";
import equipmentData from "../public/data/srd-equipment.json";
import type { SrdEquipment, SrdSpell } from "./types";

const equipmentByName = new Map<string, SrdEquipment>();
for (const entry of equipmentData as SrdEquipment[]) {
  if (entry && typeof entry.name === "string") equipmentByName.set(entry.name.toLowerCase(), entry);
}

export function srdEquipment(name: string): SrdEquipment | undefined {
  return equipmentByName.get(name.trim().toLowerCase());
}

let spellsRequest: Promise<Map<string, SrdSpell>> | null = null;

/** The spell list is large, so it is fetched once on demand instead of bundled with the sheet. */
export function loadSrdSpells(): Promise<Map<string, SrdSpell>> {
  if (!spellsRequest) {
    spellsRequest = fetch("/data/srd-spells.json")
      .then((response) => {
        if (!response.ok) throw new Error(`SRD spells request failed with ${response.status}`);
        return response.json() as Promise<SrdSpell[]>;
      })
      .then((spells) => new Map(spells.map((spell) => [spell.name.toLowerCase(), spell])))
      .catch((err: unknown) => {
        spellsRequest = null;
        throw err;
      });
  }
  return spellsRequest;
}

export function useSrdSpells(): Map<string, SrdSpell> | null {
  const [spells, setSpells] = useState<Map<string, SrdSpell> | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadSrdSpells()
      .then((map) => {
        if (!cancelled) setSpells(map);
      })
      .catch((err: unknown) => {
        console.error("Could not load SRD spell descriptions", { message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return spells;
}

export function srdSpellLine(spell: SrdSpell): string {
  return [spell.castingTime, spell.range, spell.duration].filter(Boolean).join(" · ");
}

/** SRD markdown as plain paragraphs. Emphasis markers are dropped; nothing is rendered as HTML. */
export function rulesParagraphs(markdown: string): string[] {
  return markdown
    .split(/\n\s*\n/)
    .map((block) => block.replace(/[*_]{1,3}/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
