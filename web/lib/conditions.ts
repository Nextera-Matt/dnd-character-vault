import { GLOSSARY } from "./glossary-data";

/** Stored on the character as comma-separated labels. Long enough for every list entry at once. */
export const CONDITIONS_MAX = 240;

export const CONDITION_NAMES = [
  "Blinded",
  "Charmed",
  "Deafened",
  "Exhaustion",
  "Frightened",
  "Grappled",
  "Incapacitated",
  "Invisible",
  "Paralyzed",
  "Petrified",
  "Poisoned",
  "Prone",
  "Restrained",
  "Stunned",
  "Unconscious",
  "Concentrating",
] as const;

export type ConditionName = (typeof CONDITION_NAMES)[number];

export type ActiveCondition = {
  name: ConditionName;
  level?: number;
};

const NOTES: Partial<Record<ConditionName, string>> = {
  Exhaustion: "Cumulative. Choose a level from 1 to 6.",
  Concentrating: "A spell you are holding that requires concentration.",
};

const glossaryNote = new Map<string, string>(
  GLOSSARY.filter((entry) => entry.cat === "Condition").map((entry) => [entry.term, entry.summary || entry.desc]),
);

export function conditionNote(name: ConditionName): string {
  return NOTES[name] || glossaryNote.get(name) || "";
}

function exhaustionLevel(raw: string): number | null {
  const match = /^exhaustion(?:\s+([1-6]))?$/i.exec(raw.trim());
  if (!match) return null;
  return match[1] ? Number(match[1]) : 1;
}

export function readConditions(raw: string | undefined): { active: ActiveCondition[]; other: string[] } {
  const active: ActiveCondition[] = [];
  const other: string[] = [];
  const seen = new Set<ConditionName>();
  for (const part of (raw || "").split(",")) {
    const token = part.trim();
    if (!token) continue;
    const level = exhaustionLevel(token);
    if (level != null) {
      if (seen.has("Exhaustion")) continue;
      seen.add("Exhaustion");
      active.push({ name: "Exhaustion", level });
      continue;
    }
    const name = CONDITION_NAMES.find((entry) => entry.toLowerCase() === token.toLowerCase());
    if (!name || seen.has(name)) {
      if (!name) other.push(token);
      continue;
    }
    seen.add(name);
    active.push({ name });
  }
  return { active, other };
}

export function writeConditions(active: ActiveCondition[], other: string[]): string {
  const labels = CONDITION_NAMES.flatMap((name) => {
    const hit = active.find((entry) => entry.name === name);
    if (!hit) return [];
    if (name === "Exhaustion") {
      const level = Math.min(6, Math.max(1, Math.floor(hit.level || 1)));
      return [`Exhaustion ${level}`];
    }
    return [name];
  });
  return [...labels, ...other].join(", ").slice(0, CONDITIONS_MAX);
}

export function toggleCondition(raw: string | undefined, name: ConditionName): string {
  const { active, other } = readConditions(raw);
  const next = active.some((entry) => entry.name === name)
    ? active.filter((entry) => entry.name !== name)
    : [...active, name === "Exhaustion" ? { name, level: 1 } : { name }];
  return writeConditions(next, other);
}

export function setExhaustionLevel(raw: string | undefined, level: number): string {
  const { active, other } = readConditions(raw);
  const safe = Math.min(6, Math.max(1, Math.floor(level)));
  const next = active.some((entry) => entry.name === "Exhaustion")
    ? active.map((entry) => (entry.name === "Exhaustion" ? { ...entry, level: safe } : entry))
    : [...active, { name: "Exhaustion" as const, level: safe }];
  return writeConditions(next, other);
}

export function removeOtherCondition(raw: string | undefined, token: string): string {
  const { active, other } = readConditions(raw);
  return writeConditions(
    active,
    other.filter((entry) => entry !== token),
  );
}
