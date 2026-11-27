// SRD 5.2.1 monster stat blocks, CC-BY-4.0. Shape matches scripts/srd-monsters.js
// and the server's npc-data.js validation.

export type StatEntry = {
  name: string;
  text: string;
  toHit?: number;
  damage?: string;
  damageType?: string;
};

type AbilityScores = Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>;

export type StatBlock = {
  name: string;
  meta: string;
  ac: number;
  hp: number;
  hpDice: string;
  speed: string;
  initiative: number;
  abilities: AbilityScores;
  saves: AbilityScores | null;
  skills: string;
  senses: string;
  darkvision: number;
  languages: string;
  cr: string;
  traits: StatEntry[];
  actions: StatEntry[];
  bonusActions: StatEntry[];
  reactions: StatEntry[];
  legendary: StatEntry[];
};

export type NpcRecord = {
  id: number;
  name: string;
  /** Null when the stored block could not be read; the server logs it. */
  block: StatBlock | null;
};

let monstersRequest: Promise<StatBlock[]> | null = null;

export function loadSrdMonsters(): Promise<StatBlock[]> {
  if (!monstersRequest) {
    monstersRequest = fetch("/data/srd-monsters.json")
      .then((response) => {
        if (!response.ok) throw new Error(`SRD monsters request failed with ${response.status}`);
        return response.json() as Promise<StatBlock[]>;
      })
      .catch((err: unknown) => {
        monstersRequest = null;
        throw err;
      });
  }
  return monstersRequest;
}

export function searchMonsters(monsters: StatBlock[], query: string, limit = 12): StatBlock[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return monsters.filter((monster) => monster.name.toLowerCase().includes(needle)).slice(0, limit);
}

/** Entries that can be rolled from a token: an attack bonus, damage, or both. */
export function rollableEntries(block: StatBlock): StatEntry[] {
  return [...block.actions, ...block.bonusActions, ...block.reactions, ...block.legendary].filter(
    (entry) => entry.toHit !== undefined || Boolean(entry.damage),
  );
}
