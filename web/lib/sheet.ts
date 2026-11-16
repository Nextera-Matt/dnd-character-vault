export function mod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function fmtMod(n: number): string {
  return (n >= 0 ? "+" : "") + n;
}

export function parseModifier(str: string): number {
  const n = parseInt(String(str).replace(/[^\d+-]/g, ""), 10);
  return Number.isNaN(n) ? 0 : n;
}

export function rollDie(sides: number): number {
  return 1 + Math.floor(Math.random() * sides);
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function spellText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function normalizeSpellCard(card: { name?: unknown; tag?: unknown; info?: unknown } | null | undefined): {
  name: string;
  tag: string;
  info: string;
} {
  return {
    name: spellText(card?.name),
    tag: spellText(card?.tag),
    info: spellText(card?.info),
  };
}

export function normalizeSlots(
  slots: { level: number; total: number; used: number }[] | { total?: number; used?: number } | undefined,
): { level: number; total: number; used: number }[] {
  if (Array.isArray(slots)) return slots;
  const old = slots || { total: 0, used: 0 };
  return [{ level: 1, total: old.total || 0, used: old.used || 0 }];
}

export function parseDamage(expr: string): { total: number; parts: string[] } {
  const tokens = String(expr).replace(/\s+/g, "").match(/[+-]?\d*d?\d+/gi) || [];
  let total = 0;
  const parts: string[] = [];
  tokens.forEach((tok) => {
    let sign = 1;
    let t = tok;
    if (t[0] === "+") t = t.slice(1);
    else if (t[0] === "-") {
      sign = -1;
      t = t.slice(1);
    }
    const m = t.match(/^(\d*)d(\d+)$/i);
    if (m) {
      const count = parseInt(m[1] || "1", 10);
      const sides = parseInt(m[2], 10);
      const rolls = Array.from({ length: count }, () => rollDie(sides));
      const sum = rolls.reduce((a, b) => a + b, 0);
      total += sign * sum;
      parts.push((sign < 0 ? "-" : "") + count + "d" + sides + "[" + rolls.join(",") + "]");
    } else {
      const num = parseInt(t, 10) || 0;
      total += sign * num;
      parts.push((sign < 0 ? "-" : "+") + num);
    }
  });
  return { total, parts };
}

export const SKILL_ABILITY: Record<string, "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA"> = {
  Acrobatics: "DEX",
  "Animal Handling": "WIS",
  Arcana: "INT",
  Athletics: "STR",
  Deception: "CHA",
  History: "INT",
  Insight: "WIS",
  Intimidation: "CHA",
  Investigation: "INT",
  Medicine: "WIS",
  Nature: "INT",
  Perception: "WIS",
  Performance: "CHA",
  Persuasion: "CHA",
  Religion: "INT",
  "Sleight of Hand": "DEX",
  Stealth: "DEX",
  Survival: "WIS",
};

export function abilityScore(abilities: { key: string; score: number }[], key: string): number {
  return abilities.find((a) => a.key === key)?.score ?? 10;
}

export function derivedInit(abilities: { key: string; score: number }[]): string {
  return fmtMod(mod(abilityScore(abilities, "DEX")));
}

export function derivedSkillVal(
  abilities: { key: string; score: number }[],
  prof: number,
  skill: { name: string; proficient?: boolean },
): string {
  const abi = SKILL_ABILITY[skill.name] || "INT";
  return fmtMod(mod(abilityScore(abilities, abi)) + (skill.proficient ? Number(prof) || 0 : 0));
}

export function skillIsAuto(skill: { override?: boolean }): boolean {
  return skill.override === false;
}

export function initIsAuto(vitals: { initOverride?: boolean }): boolean {
  return vitals.initOverride === false;
}

export const SKILL_LIST = [
  "Acrobatics",
  "Animal Handling",
  "Arcana",
  "Athletics",
  "Deception",
  "History",
  "Insight",
  "Intimidation",
  "Investigation",
  "Medicine",
  "Nature",
  "Perception",
  "Performance",
  "Persuasion",
  "Religion",
  "Sleight of Hand",
  "Stealth",
  "Survival",
];

export const LANGUAGE_LIST = [
  "Common",
  "Dwarvish",
  "Elvish",
  "Giant",
  "Gnomish",
  "Goblin",
  "Halfling",
  "Orc",
  "Abyssal",
  "Celestial",
  "Draconic",
  "Deep Speech",
  "Infernal",
  "Primordial",
  "Sylvan",
  "Undercommon",
];

export const WEAPON_LIST = [
  "Unarmed Strike",
  "Club",
  "Dagger",
  "Greatclub",
  "Handaxe",
  "Javelin",
  "Light Hammer",
  "Mace",
  "Quarterstaff",
  "Sickle",
  "Spear",
  "Dart",
  "Light Crossbow",
  "Shortbow",
  "Sling",
  "Battleaxe",
  "Flail",
  "Glaive",
  "Greataxe",
  "Greatsword",
  "Halberd",
  "Lance",
  "Longsword",
  "Maul",
  "Morningstar",
  "Pike",
  "Rapier",
  "Scimitar",
  "Shortsword",
  "Trident",
  "War Pick",
  "Warhammer",
  "Whip",
  "Blowgun",
  "Hand Crossbow",
  "Heavy Crossbow",
  "Longbow",
  "Net",
];
