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

function wholeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function spellHasCombatRoll(spell: { bonus?: string | null; damage?: string | null } | null | undefined): boolean {
  if (!spell) return false;
  return (spell.bonus ?? "").trim() !== "" || (spell.damage ?? "").trim() !== "";
}

export function gearText(item: unknown): string {
  if (typeof item === "string") return item;
  if (typeof item === "number" || typeof item === "boolean") return String(item);
  if (item && typeof item === "object" && "name" in item && typeof item.name === "string") return item.name;
  return "";
}

export function normalizeSpellCard(card: {
  name?: unknown;
  tag?: unknown;
  info?: unknown;
  bonus?: unknown;
  damage?: unknown;
  level?: unknown;
  free?: unknown;
  freeUsed?: unknown;
  override?: unknown;
} | null | undefined): {
  name: string;
  tag: string;
  info: string;
  bonus: string;
  damage: string;
  level: number;
  free: number;
  freeUsed: number;
  override?: boolean;
} {
  const free = wholeNumber(card?.free);
  return {
    name: spellText(card?.name),
    tag: spellText(card?.tag),
    info: spellText(card?.info),
    bonus: spellText(card?.bonus),
    damage: spellText(card?.damage),
    level: wholeNumber(card?.level),
    free,
    freeUsed: Math.min(wholeNumber(card?.freeUsed), free),
    ...(typeof card?.override === "boolean" ? { override: card.override } : {}),
  };
}

// Marks the lowest unused slot that can cast the spell. A 1st-level spell
// spends a 1st-level slot while any remain, then a higher one.
export function spendSpellSlot(
  slots: { level: number; total: number; used: number }[],
  spellLevel: number,
): { level: number } | null {
  if (spellLevel <= 0) return null;
  const exact = slots.find((tier) => tier.level === spellLevel && tier.used < tier.total);
  const higher = slots
    .filter((tier) => tier.level > spellLevel && tier.used < tier.total)
    .sort((a, b) => a.level - b.level)[0];
  const tier = exact || higher;
  if (!tier) return null;
  tier.used += 1;
  return { level: tier.level };
}

// A cantrip spends nothing. A free use, such as Shield once per long rest,
// is consumed before any pip is marked. Otherwise the lowest legal slot is
// marked. With no slot left, the pips stay as they were.
export function resolveCast(
  spell: { level?: unknown; free?: unknown; freeUsed?: unknown },
  slots: { level: number; total: number; used: number }[],
): {
  level: number;
  freeUsed: number;
  slots: { level: number; total: number; used: number }[];
  marked: number | null;
} {
  const level = wholeNumber(spell?.level);
  const free = wholeNumber(spell?.free);
  const freeUsed = Math.min(wholeNumber(spell?.freeUsed), free);
  const nextSlots = slots.map((tier) => ({ level: tier.level, total: tier.total, used: tier.used }));
  if (level <= 0) return { level, freeUsed, slots: nextSlots, marked: null };
  if (freeUsed < free) return { level, freeUsed: freeUsed + 1, slots: nextSlots, marked: null };
  const spent = spendSpellSlot(nextSlots, level);
  return { level, freeUsed, slots: nextSlots, marked: spent ? spent.level : null };
}

/** Applies free uses spent elsewhere (a token, a GM) to the matching prepared spells. */
export function mergeSpellFreeUses<T extends { name?: string; free?: number; freeUsed?: number }>(
  prepared: T[],
  freeUsed: Record<string, number> | undefined,
): T[] {
  if (!freeUsed) return prepared;
  return prepared.map((spell) =>
    spell.name && (spell.free || 0) > 0 && typeof freeUsed[spell.name] === "number" ? { ...spell, freeUsed: freeUsed[spell.name] } : spell,
  );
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

/**
 * Auto initiative and skills are read back from the ability list alone.
 * Jack of All Trades is stored on that list so the readout matches the saved bonus.
 */
const jackOfAllTradesByAbilities = new WeakMap<object, number>();

/** Half proficiency, rounded down, from bard level 2. Otherwise 0. */
export function jackOfAllTradesBonus(
  data: {
    level?: unknown;
    subtitle?: string;
    vitals?: { level?: unknown; prof?: number };
    choices?: { classId?: string };
    traits?: { title?: string; body?: string }[];
    cantrips?: { tag?: string }[];
    prepared?: { tag?: string }[];
  },
  proficiency?: number,
): number {
  if (detectSheetClass(data) !== "bard") return 0;
  const level = characterLevel(data);
  if (level == null || level < 2) return 0;
  const prof = Math.floor(Number(proficiency ?? data.vitals?.prof) || 0);
  if (prof <= 0) return 0;
  return Math.floor(prof / 2);
}

export function noteJackOfAllTrades(abilities: object, bonus: number): void {
  jackOfAllTradesByAbilities.set(abilities, Math.max(0, Math.floor(bonus)));
}

function jackOn(abilities: object, explicit?: number): number {
  if (explicit != null) return Math.max(0, Math.floor(explicit));
  return jackOfAllTradesByAbilities.get(abilities) ?? 0;
}

export function derivedInit(abilities: { key: string; score: number }[], untrainedBonus?: number): string {
  return fmtMod(mod(abilityScore(abilities, "DEX")) + jackOn(abilities, untrainedBonus));
}

export function derivedSkillVal(
  abilities: { key: string; score: number }[],
  prof: number,
  skill: { name: string; proficient?: boolean; expertise?: boolean },
  untrainedBonus?: number,
): string {
  const abi = SKILL_ABILITY[skill.name] || "INT";
  const trained = skill.proficient ? (Number(prof) || 0) * (skill.expertise ? 2 : 1) : 0;
  const jack = skill.proficient ? 0 : jackOn(abilities, untrainedBonus);
  return fmtMod(mod(abilityScore(abilities, abi)) + trained + jack);
}

/** Auto skills follow the ability. An overridden skill keeps the number the player typed. */
export function shownSkillModifier(
  abilities: { key: string; score: number }[],
  prof: number,
  skill: { name: string; val?: string; proficient?: boolean; expertise?: boolean; override?: boolean },
): string {
  if (skill.override === false) return derivedSkillVal(abilities, prof, skill);
  return skill.val ?? "+0";
}

export function skillIsAuto(skill: { override?: boolean }): boolean {
  return skill.override === false;
}

export function initIsAuto(vitals: { initOverride?: boolean }): boolean {
  return vitals.initOverride === false;
}

export function subtitleLevel(subtitle: string): number | null {
  const text = subtitle.replace(/<[^>]*>/g, " ").replace(/&middot;|&#183;|&nbsp;/gi, " ");
  const match = text.match(/\bLevel\s+(\d+)\b/i);
  if (!match) return null;
  const n = Math.floor(Number(match[1]));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function storedCharacterLevel(data: { level?: unknown; vitals?: { level?: unknown } }): number | null {
  const raw = data.vitals && data.vitals.level != null && data.vitals.level !== "" ? data.vitals.level : data.level;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function characterLevel(data: {
  level?: unknown;
  subtitle?: string;
  vitals?: { level?: unknown };
}): number | null {
  return storedCharacterLevel(data) ?? subtitleLevel(data.subtitle || "");
}

export function sheetClassText(data: {
  subtitle?: string;
  traits?: { title?: string; body?: string }[];
  cantrips?: { tag?: string }[];
  prepared?: { tag?: string }[];
}): string {
  return [
    data.subtitle || "",
    ...(data.traits || []).map((trait) => `${trait.title || ""} ${trait.body || ""}`),
    ...(data.cantrips || []).map((spell) => spell.tag || ""),
    ...(data.prepared || []).map((spell) => spell.tag || ""),
  ]
    .join("\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&middot;|&#183;|&nbsp;/gi, " ");
}

export type SheetClass =
  | "barbarian"
  | "bard"
  | "cleric"
  | "druid"
  | "fighter"
  | "monk"
  | "paladin"
  | "ranger"
  | "rogue"
  | "sorcerer"
  | "warlock"
  | "wizard"
  | "unknown"
  | "ambiguous";

const CLASS_WORDS: { id: Exclude<SheetClass, "unknown" | "ambiguous">; word: string }[] = [
  { id: "barbarian", word: "barbarian" },
  { id: "bard", word: "bard" },
  { id: "cleric", word: "cleric" },
  { id: "druid", word: "druid" },
  { id: "fighter", word: "fighter" },
  { id: "monk", word: "monk" },
  { id: "paladin", word: "paladin" },
  { id: "ranger", word: "ranger" },
  { id: "rogue", word: "rogue" },
  { id: "sorcerer", word: "sorcerer" },
  { id: "warlock", word: "warlock" },
  { id: "wizard", word: "wizard" },
];

function classMentions(text: string): Exclude<SheetClass, "unknown" | "ambiguous">[] {
  const found: Exclude<SheetClass, "unknown" | "ambiguous">[] = [];
  for (const entry of CLASS_WORDS) {
    if (new RegExp(`\\b${entry.word}s?\\b`, "i").test(text)) found.push(entry.id);
  }
  if (!found.includes("sorcerer") && /\binnate sorcery\b/i.test(text)) found.push("sorcerer");
  return found;
}

export function detectSheetClass(data: {
  subtitle?: string;
  traits?: { title?: string; body?: string }[];
  cantrips?: { tag?: string }[];
  prepared?: { tag?: string }[];
  choices?: { classId?: string };
}): SheetClass {
  const subtitle = (data.subtitle || "").replace(/<[^>]*>/g, " ").replace(/&middot;|&#183;|&nbsp;/gi, " ");
  const inSubtitle = classMentions(subtitle);
  if (inSubtitle.length === 1) return inSubtitle[0];
  const saved = (data.choices?.classId || "").toLowerCase();
  const savedHit = CLASS_WORDS.find((entry) => entry.id === saved);
  if (savedHit) return savedHit.id;
  if (inSubtitle.length > 1) return "ambiguous";
  const inSheet = classMentions(sheetClassText(data));
  if (inSheet.length > 1) return "ambiguous";
  if (inSheet.length === 1) return inSheet[0];
  return "unknown";
}

export function isShadowSorcerer(data: {
  subtitle?: string;
  traits?: { title?: string; body?: string }[];
  cantrips?: { tag?: string }[];
  prepared?: { tag?: string }[];
}): boolean {
  return detectSheetClass(data) === "sorcerer" && /\bshadow\b/i.test(sheetClassText(data));
}

export function hasElvenLineage(data: {
  subtitle?: string;
  traits?: { title?: string; body?: string }[];
  cantrips?: { tag?: string }[];
  prepared?: { tag?: string }[];
  choices?: { species?: string; speciesLineage?: string };
}): boolean {
  const species = (data.choices?.species || "").trim().toLowerCase();
  const lineage = (data.choices?.speciesLineage || "").trim().toLowerCase();
  if (species) {
    if (species !== "elf") return false;
    if (lineage) return lineage === "high-elf" || lineage === "high elf";
  }
  return /\b(high elf|elven lineage)\b/i.test(sheetClassText(data));
}

const OTHER_FEATURE_TAG = /magic initiate|elven lineage|lineage|species|racial|feat/i;

function spellName(card: { name?: string }): string {
  return (card.name || "").trim();
}

/** A class-list spell counts. A spell granted by another feature does not, whatever its name is. */
function countsAsSorcererList(card: { name?: string; tag?: string }): boolean {
  if (!spellName(card)) return false;
  const tag = card.tag || "";
  if (OTHER_FEATURE_TAG.test(tag)) return false;
  if (!tag.trim()) return true;
  return /\bsorcerer\b/i.test(tag);
}

export function sorcererCantrips<T extends { name?: string; tag?: string }>(cantrips: T[]): T[] {
  return cantrips.filter((card) => countsAsSorcererList(card));
}

export function sorcererPrepared<T extends { name?: string; tag?: string }>(prepared: T[]): T[] {
  return prepared.filter((card) => countsAsSorcererList(card));
}

export type LevelUpSpellCard = {
  name: string;
  tag: string;
  info: string;
  bonus: string;
  damage: string;
  level: number;
  free: number;
  freeUsed: number;
};

// Attack or damage only. Anything not listed stays blank so the sheet does not invent a roll.
const CANTRIP_ROLLS: Record<string, { attack?: boolean; damage: string; beams?: boolean }> = {
  "acid splash": { damage: "1d6" },
  "chill touch": { attack: true, damage: "1d10" },
  "eldritch blast": { attack: true, damage: "1d10", beams: true },
  "fire bolt": { attack: true, damage: "1d10" },
  "mind sliver": { damage: "1d6" },
  "poison spray": { attack: true, damage: "1d12" },
  "ray of frost": { attack: true, damage: "1d8" },
  "shocking grasp": { attack: true, damage: "1d8" },
  "sorcerous burst": { attack: true, damage: "1d8" },
  "thunderclap": { damage: "1d6" },
};

const PREPARED_ROLLS: Record<string, { attack?: boolean; damage: string }> = {
  "burning hands": { damage: "3d6" },
  "chromatic orb": { attack: true, damage: "3d8" },
  "cloud of daggers": { damage: "4d4" },
  "dragon's breath": { damage: "3d6" },
  "flaming sphere": { damage: "2d6" },
  "magic missile": { damage: "3d4+3" },
  "scorching ray": { attack: true, damage: "2d6" },
  shatter: { damage: "3d8" },
  thunderwave: { damage: "2d8" },
  "witch bolt": { attack: true, damage: "1d12" },
};

// 2024 sorcerer spells that are 2nd level. A typed name not in this set stays 1st.
const SORCERER_LEVEL_2 = new Set([
  "alter self",
  "blindness/deafness",
  "blur",
  "cloud of daggers",
  "crown of madness",
  "darkness",
  "darkvision",
  "detect thoughts",
  "dragon's breath",
  "enhance ability",
  "enlarge/reduce",
  "flame blade",
  "flaming sphere",
  "gust of wind",
  "hold person",
  "invisibility",
  "knock",
  "levitate",
  "magic weapon",
  "mind spike",
  "mirror image",
  "misty step",
  "phantasmal force",
  "scorching ray",
  "see invisibility",
  "shatter",
  "spider climb",
  "suggestion",
  "web",
]);

function spellLookupKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function knownSpellRoll(name: string): { attack?: boolean; damage: string; beams?: boolean } | undefined {
  const key = spellLookupKey(name);
  return CANTRIP_ROLLS[key] || PREPARED_ROLLS[key];
}

function charismaSpellAttack(sheet: { abilities: { key: string; score: number }[]; vitals: { prof?: number } }): string {
  const prof = Number(sheet.vitals?.prof) || 0;
  return fmtMod(prof + mod(abilityScore(sheet.abilities || [], "CHA")));
}

function blankSpell(name: string, level: number, basics?: { attack?: boolean; damage: string }, attack?: string): LevelUpSpellCard {
  return {
    name,
    tag: "Sorcerer",
    info: "",
    bonus: basics?.attack && attack ? attack : "",
    damage: basics?.damage || "",
    level,
    free: 0,
    freeUsed: 0,
  };
}

export function levelUpCantrip(
  name: string,
  sheet: { abilities: { key: string; score: number }[]; vitals: { prof?: number } },
): LevelUpSpellCard | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return blankSpell(trimmed, 0, CANTRIP_ROLLS[spellLookupKey(trimmed)], charismaSpellAttack(sheet));
}

export function levelUpPreparedSpell(
  name: string,
  sheet: { abilities: { key: string; score: number }[]; vitals: { prof?: number } },
): LevelUpSpellCard | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const key = spellLookupKey(trimmed);
  return blankSpell(trimmed, SORCERER_LEVEL_2.has(key) ? 2 : 1, PREPARED_ROLLS[key], charismaSpellAttack(sheet));
}

export function raiseSorcererLevel4Slots(slots: { level: number; total: number; used: number }[]): void {
  const targets = [
    { level: 1, total: 4 },
    { level: 2, total: 3 },
  ];
  targets.forEach((target) => {
    const tier = slots.find((row) => row.level === target.level);
    if (!tier) slots.push({ level: target.level, total: target.total, used: 0 });
    else tier.total = Math.max(tier.total, target.total);
  });
}

// 2024 sorcerer, level 3 to 4. Proficiency stays where it is (+2 at this
// tier). Sorcery points become 4 and the prepared allowance becomes 7.
// Slot totals rise to four 1st-level and three 2nd-level without clearing
// used pips. Ability scores are copied through unchanged: the ASI is a choice.
export function advanceSorcererFrom3To4(sheet: {
  proficiency: number;
  abilities: { key: string; score: number }[];
  slots: { level: number; total: number; used: number }[];
}): {
  proficiency: number;
  sorceryPoints: number;
  preparedCount: number;
  slots: { level: number; total: number; used: number }[];
  abilities: { key: string; score: number }[];
  asi: "choice";
} {
  const slots = sheet.slots.map((tier) => ({ level: tier.level, total: tier.total, used: tier.used }));
  raiseSorcererLevel4Slots(slots);
  return {
    proficiency: sheet.proficiency,
    sorceryPoints: 4,
    preparedCount: 7,
    slots,
    abilities: sheet.abilities.map((ability) => ({ ...ability })),
    asi: "choice",
  };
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
