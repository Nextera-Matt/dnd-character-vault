import catalogJson from "../public/data/srd-classes.json";
import { lineageLabel, speciesById } from "./species";
import {
  LANGUAGE_LIST,
  SKILL_LIST,
  abilityScore,
  fmtMod,
  knownSpellRoll,
  mod,
  sorcererCantrips,
  sorcererPrepared,
  type LevelUpSpellCard,
} from "./sheet";

export type AbilityKey = "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA";

export type ClassFeature = { name: string; nextStep: string };

export type ClassSlot = { level: number; total: number };

export type PactSlots = { count: number; slotLevel: number };

export type ClassLevelRow = {
  level: number;
  proficiency: number;
  features: ClassFeature[];
  resources: Record<string, string>;
  cantrips: number | null;
  prepared: number | null;
  slots: ClassSlot[];
  pact: PactSlots | null;
};

export type ClassSpellRef = { name: string; level: number };

export type ChoiceOption = { name: string; detail: string; minLevel?: number };

export type ChoiceGrant = { level: number; count: number; requiresSubclass?: string };

export type ChoiceDef = {
  id: string;
  label: string;
  storage: string;
  single: boolean;
  custom: boolean;
  replaceOnLevel: boolean;
  resource: string;
  optionSource: string;
  weaponFilter: string;
  grants: ChoiceGrant[];
  options: ChoiceOption[];
  classSkills: string[];
  spellLists: string[];
  spellLevel: number | null;
  spellLevelByGrant: Record<string, number>;
  note: string;
};

export type SubclassDef = { name: string; features: { level: number; name: string; nextStep: string }[] };

export type ClassDef = {
  id: string;
  name: string;
  hitDie: number;
  primaryAbilities: AbilityKey[];
  primaryAbilityText: string;
  spellcastingAbility: AbilityKey | null;
  levels: ClassLevelRow[];
  spells: ClassSpellRef[];
  subclasses: SubclassDef[];
  choices: ChoiceDef[];
};

export type FeatRef = { name: string; category: string; detail: string };

type SrdCatalog = {
  classes: ClassDef[];
  feats: FeatRef[];
  fightingStyles: FeatRef[];
  weapons: { name: string; melee: boolean }[];
};

const catalog = catalogJson as SrdCatalog;

export type GainedPick = { name: string; gainedAt: number };

export type CharacterChoices = {
  classId: string;
  subclass: string;
  subclassGainedAt: number;
  species: string;
  speciesLineage: string;
  speciesSize: string;
  speciesSpellAbility: string;
  speciesFeat: string;
  speciesCantrip: string;
  speciesSkills: string[];
  speciesFeatSkills: string[];
  speciesGranted: boolean;
  background: string;
  backgroundTool: string;
  backgroundMode: "" | "split" | "even";
  backgroundPlusTwo: string;
  backgroundPlusOne: string;
  backgroundPackage: string;
  metamagic: GainedPick[];
  fightingStyle: GainedPick[];
  expertise: GainedPick[];
  invocations: GainedPick[];
  weaponMastery: GainedPick[];
  picks: Record<string, GainedPick[]>;
};

const LIST_KEYS = ["metamagic", "fightingStyle", "expertise", "invocations", "weaponMastery"] as const;
type ListKey = (typeof LIST_KEYS)[number];

export type SlotTier = { level: number; total: number; used: number };

const OTHER_FEATURE_TAG = /magic initiate|elven lineage|lineage|species|racial|feat/i;

const RESOURCE_TIPS: Record<string, string> = {
  Rages: "Track expended Rages. You regain one on a Short Rest and all of them on a Long Rest.",
  "Rage Damage": "Add this bonus to Strength damage while Rage is active.",
  "Weapon Mastery": "This is how many weapons can use a mastery. The picker saves the weapons.",
  "Bardic Die": "Your Bardic Inspiration die is this size.",
  "Channel Divinity": "Track Channel Divinity uses. One use returns on a Short Rest.",
  "Wild Shape": "Track Wild Shape uses. One use returns on a Short Rest.",
  "Second Wind": "Track Second Wind uses. One returns on a Short Rest.",
  "Martial Arts": "Unarmed Strikes and monk weapons use this die.",
  "Focus Points": "Track Focus Points. You regain them when you finish a rest.",
  "Unarmored Movement": "Add this to your speed while you wear no armor.",
  "Favored Enemy": "This is how many times you can cast Hunter's Mark without a slot.",
  "Sneak Attack": "Add these dice once on a turn when the attack qualifies.",
  "Sorcery Points": "You cannot keep more sorcery points than this number.",
  "Eldritch Invocations": "This is how many invocations you know. The picker saves them.",
};

export function classCatalog(): ClassDef[] {
  return catalog.classes;
}

export function classById(id: string): ClassDef | undefined {
  return catalog.classes.find((entry) => entry.id === id);
}

export function featChoices(kind: "asi" | "epic"): FeatRef[] {
  if (kind === "epic") return catalog.feats.filter((feat) => feat.category === "Epic Boon");
  return catalog.feats.filter((feat) => feat.category === "Origin" || feat.category === "General");
}

export function emptyChoices(): CharacterChoices {
  return {
    classId: "",
    subclass: "",
    subclassGainedAt: 0,
    species: "",
    speciesLineage: "",
    speciesSize: "",
    speciesSpellAbility: "",
    speciesFeat: "",
    speciesCantrip: "",
    speciesSkills: [],
    speciesFeatSkills: [],
    speciesGranted: false,
    background: "",
    backgroundTool: "",
    backgroundMode: "",
    backgroundPlusTwo: "",
    backgroundPlusOne: "",
    backgroundPackage: "",
    metamagic: [],
    fightingStyle: [],
    expertise: [],
    invocations: [],
    weaponMastery: [],
    picks: {},
  };
}

function asNameList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!name || names.some((existing) => existing.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
    if (names.length >= 8) break;
  }
  return names;
}

function asPick(value: unknown, fallbackLevel: number): GainedPick | null {
  if (typeof value === "string") {
    const name = value.trim();
    return name ? { name, gainedAt: fallbackLevel } : null;
  }
  if (!value || typeof value !== "object" || !("name" in value) || typeof value.name !== "string") return null;
  const name = value.name.trim();
  const gained = "gainedAt" in value ? Number(value.gainedAt) : fallbackLevel;
  if (!name) return null;
  return { name, gainedAt: Number.isFinite(gained) && gained > 0 ? Math.floor(gained) : fallbackLevel };
}

export function readChoices(raw: unknown): CharacterChoices {
  const choices = emptyChoices();
  if (!raw || typeof raw !== "object") return choices;
  const record = raw as Record<string, unknown>;
  if (typeof record.classId === "string") choices.classId = record.classId;
  if (typeof record.subclass === "string") choices.subclass = record.subclass;
  if (typeof record.species === "string") choices.species = record.species.trim().toLowerCase();
  if (typeof record.speciesLineage === "string") choices.speciesLineage = record.speciesLineage.trim().toLowerCase();
  if (record.speciesSize === "Small" || record.speciesSize === "Medium") choices.speciesSize = record.speciesSize;
  if (typeof record.speciesSpellAbility === "string") {
    const ability = record.speciesSpellAbility.trim().toUpperCase();
    if (ability === "INT" || ability === "WIS" || ability === "CHA") choices.speciesSpellAbility = ability;
  }
  if (typeof record.speciesFeat === "string") choices.speciesFeat = record.speciesFeat.trim();
  if (typeof record.speciesCantrip === "string") choices.speciesCantrip = record.speciesCantrip.trim();
  choices.speciesSkills = asNameList(record.speciesSkills);
  choices.speciesFeatSkills = asNameList(record.speciesFeatSkills);
  choices.speciesGranted = record.speciesGranted === true;
  if (typeof record.background === "string") choices.background = record.background.trim().toLowerCase();
  if (typeof record.backgroundTool === "string") choices.backgroundTool = record.backgroundTool.trim();
  if (record.backgroundMode === "split" || record.backgroundMode === "even") choices.backgroundMode = record.backgroundMode;
  if (typeof record.backgroundPlusTwo === "string") choices.backgroundPlusTwo = record.backgroundPlusTwo.trim().toUpperCase();
  if (typeof record.backgroundPlusOne === "string") choices.backgroundPlusOne = record.backgroundPlusOne.trim().toUpperCase();
  if (record.backgroundPackage === "A" || record.backgroundPackage === "B") choices.backgroundPackage = record.backgroundPackage;
  const gained = Number(record.subclassGainedAt);
  if (Number.isFinite(gained) && gained > 0) choices.subclassGainedAt = Math.floor(gained);
  for (const key of LIST_KEYS) {
    const value = record[key];
    if (!Array.isArray(value)) continue;
    choices[key] = value.map((item) => asPick(item, 1)).filter((item): item is GainedPick => item != null);
  }
  if (record.picks && typeof record.picks === "object") {
    for (const [key, value] of Object.entries(record.picks as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      choices.picks[key] = value.map((item) => asPick(item, 1)).filter((item): item is GainedPick => item != null);
    }
  }
  return choices;
}

export function levelRow(def: ClassDef, level: number): ClassLevelRow | undefined {
  return def.levels.find((row) => row.level === level);
}

export function averageHpGain(hitDie: number, conMod: number): number {
  return Math.floor(hitDie / 2) + 1 + conMod;
}

/** Draconic Resilience: +3 hit points at sorcerer level 3, then +1 at each later sorcerer level. */
export function draconicResilienceHp(subclass: string, level: number): number {
  if (!/draconic/i.test(subclass)) return 0;
  if (level === 3) return 3;
  if (level > 3) return 1;
  return 0;
}

export function levelOneHp(hitDie: number, conMod: number): number {
  return hitDie + conMod;
}

export function nextProficiencyLevel(def: ClassDef, level: number): number | null {
  const row = levelRow(def, level);
  if (!row) return null;
  const next = def.levels.find((entry) => entry.level > level && entry.proficiency > row.proficiency);
  return next ? next.level : null;
}

export function resourceTip(name: string): string {
  return RESOURCE_TIPS[name] || `Track ${name} at the new table value.`;
}

export function changedResources(from: ClassLevelRow | undefined, to: ClassLevelRow | undefined): { name: string; from: string; to: string; tip: string }[] {
  if (!to) return [];
  const keys = new Set([...Object.keys(from?.resources || {}), ...Object.keys(to.resources)]);
  const changes: { name: string; from: string; to: string; tip: string }[] = [];
  for (const name of keys) {
    const prev = from?.resources[name] || "—";
    const next = to.resources[name] || "—";
    if (prev === next) continue;
    changes.push({ name, from: prev || "—", to: next || "—", tip: resourceTip(name) });
  }
  return changes;
}

export function sorceryPointValue(row: ClassLevelRow | undefined): number | null {
  const raw = row?.resources["Sorcery Points"];
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function featuresForLevel(def: ClassDef, level: number, subclassName: string): ClassFeature[] {
  const row = levelRow(def, level);
  if (!row) return [];
  const subclass = def.subclasses.find((entry) => entry.name.toLowerCase() === subclassName.trim().toLowerCase());
  const extra = (subclass?.features || []).filter((feature) => feature.level === level);
  const shown: ClassFeature[] = [];
  for (const feature of row.features) {
    if (/subclass feature/i.test(feature.name) && extra.length > 0) {
      shown.push(...extra);
      continue;
    }
    if (/subclass/i.test(feature.name)) continue;
    shown.push(feature);
  }
  return shown;
}

export function milestoneText(def: ClassDef, level: number, subclassName: string): string {
  return [1, 2]
    .map((step) => {
      const next = level + step;
      if (next > 20) return "";
      const names = featuresForLevel(def, next, subclassName).map((feature) => feature.name);
      return `Level ${next}: ${names.length ? names.join(", ") : "no new class feature"}`;
    })
    .filter(Boolean)
    .join(". ");
}

export function asiKind(def: ClassDef, level: number): "asi" | "epic" | null {
  const row = levelRow(def, level);
  if (!row) return null;
  if (row.features.some((feature) => /epic boon/i.test(feature.name))) return "epic";
  if (row.features.some((feature) => /ability score improvement/i.test(feature.name))) return "asi";
  return null;
}

export const ABILITY_LABEL: Record<AbilityKey, string> = {
  STR: "Strength",
  DEX: "Dexterity",
  CON: "Constitution",
  INT: "Intelligence",
  WIS: "Wisdom",
  CHA: "Charisma",
};

export function suggestAsi(
  classId: string,
  primaries: AbilityKey[],
  abilities: { key: string; score: number }[],
): { first: AbilityKey; second: AbilityKey; reason: string } | null {
  const def = classById(classId);
  const labels = def?.primaryAbilityText || primaries.map((key) => ABILITY_LABEL[key]).filter(Boolean).join(" or ");
  const className = def?.name || classId;
  const score = (key: string) => abilityScore(abilities, key);
  const others = primaries.filter((key) => key !== "CON");
  if (others.length === 0 || !labels) return null;
  const odd = others.find((key) => score(key) % 2 === 1);
  const focus = odd && score("CON") % 2 === 1
    ? odd
    : [...others].sort((a, b) => score(b) - score(a) || primaries.indexOf(a) - primaries.indexOf(b))[0];
  return {
    first: "CON",
    second: focus,
    reason: `Suggested for a ${className}: +1 Constitution and +1 ${ABILITY_LABEL[focus]}. Primary ability: ${labels}. Accept it only if you want that split.`,
  };
}

const ABILITY_INCREASE_KEY = "abilityScores";

export function asiRecordedAt(choices: CharacterChoices, level: number): GainedPick | null {
  return (choices.picks[ABILITY_INCREASE_KEY] || []).find((pick) => pick.gainedAt === level) ?? null;
}

/** No stored increase yet, so the guide must ask before offering Accept. A stored pick is already recorded. */
export function abilityIncreasePrompt(choices: CharacterChoices, level: number): "recorded" | "unconfirmed" {
  return asiRecordedAt(choices, level) ? "recorded" : "unconfirmed";
}

export type AbilityIncrease =
  | { mode: "split"; first: string; second: string }
  | { mode: "plusTwo"; key: string }
  | { mode: "feat"; name: string };

/**
 * Records one increase or feat for a level and applies it to a copy of the scores.
 * A second call for that level leaves the scores unchanged unless `another` is set.
 * Level-down does not call this and does not remove the record.
 */
function raiseScore(score: number, amount: number, maximum: number): number {
  const raised = score + amount;
  if (raised <= maximum) return raised;
  return Math.max(score, maximum);
}

export function applyAbilityIncrease<T extends { key: string; score: number }>(
  abilities: T[],
  choices: CharacterChoices,
  level: number,
  increase: AbilityIncrease,
  options?: { another?: boolean; maximum?: number },
): { applied: boolean; abilities: T[] } {
  if (asiRecordedAt(choices, level) && !options?.another) {
    return { applied: false, abilities };
  }
  const maximum = options?.maximum ?? 20;
  const next = abilities.map((ability) => ({ ...ability }));
  let label = "";
  if (increase.mode === "feat") {
    const name = increase.name.trim();
    if (!name) return { applied: false, abilities };
    label = `Feat: ${name}`;
    const feats = choices.picks.feats || [];
    choices.picks.feats = [...feats, { name, gainedAt: level }];
  } else if (increase.mode === "plusTwo") {
    const ability = next.find((row) => row.key === increase.key);
    if (!ability) return { applied: false, abilities };
    ability.score = raiseScore(ability.score, 2, maximum);
    label = `+2 ${increase.key}`;
  } else {
    let changed = false;
    for (const key of [increase.first, increase.second]) {
      const ability = next.find((row) => row.key === key);
      if (!ability) continue;
      ability.score = raiseScore(ability.score, 1, maximum);
      changed = true;
    }
    if (!changed) return { applied: false, abilities };
    label = `+1 ${increase.first} and +1 ${increase.second}`;
  }
  const list = choices.picks[ABILITY_INCREASE_KEY] || [];
  choices.picks[ABILITY_INCREASE_KEY] = [...list, { name: label, gainedAt: level }];
  return { applied: true, abilities: next };
}

function copySlots(slots: SlotTier[]): SlotTier[] {
  return slots.map((tier) => ({ level: tier.level, total: tier.total, used: tier.used }));
}

export function raiseSlots(current: SlotTier[], from: ClassLevelRow | undefined, to: ClassLevelRow): SlotTier[] {
  if (to.pact) return raisePact(current, from?.pact ?? null, to.pact);
  const next = copySlots(current);
  for (const target of to.slots) {
    if (target.total <= 0) continue;
    const tier = next.find((row) => row.level === target.level);
    if (!tier) next.push({ level: target.level, total: target.total, used: 0 });
    else tier.total = Math.max(tier.total, target.total);
  }
  return next.sort((a, b) => a.level - b.level);
}

function raisePact(current: SlotTier[], from: PactSlots | null, pact: PactSlots): SlotTier[] {
  const next = copySlots(current);
  const dest = next.find((tier) => tier.level === pact.slotLevel);
  const source = from && from.slotLevel !== pact.slotLevel ? next.find((tier) => tier.level === from.slotLevel) : undefined;
  if (source && !dest) {
    source.level = pact.slotLevel;
    source.total = Math.max(source.total, pact.count);
    return next.sort((a, b) => a.level - b.level);
  }
  if (dest) {
    dest.total = Math.max(dest.total, pact.count);
    if (source && source !== dest && source.used === 0 && from && source.total === from.count) {
      return next.filter((tier) => tier !== source).sort((a, b) => a.level - b.level);
    }
    return next.sort((a, b) => a.level - b.level);
  }
  next.push({ level: pact.slotLevel, total: pact.count, used: 0 });
  return next.sort((a, b) => a.level - b.level);
}

export type SlotLowering = { slots: SlotTier[]; notes: string[]; changed: boolean };

export function lowerSlots(current: SlotTier[], from: ClassLevelRow, to: ClassLevelRow): SlotLowering {
  if (from.pact && to.pact) return lowerPact(current, from.pact, to.pact);
  const next = copySlots(current);
  const notes: string[] = [];
  let changed = false;
  const levels = new Set<number>([...from.slots.map((tier) => tier.level), ...to.slots.map((tier) => tier.level)]);
  for (const level of [...levels].sort((a, b) => a - b)) {
    const oldTotal = from.slots.find((tier) => tier.level === level)?.total ?? 0;
    const newTotal = to.slots.find((tier) => tier.level === level)?.total ?? 0;
    if (oldTotal === newTotal) continue;
    const tier = next.find((row) => row.level === level);
    if (!tier) continue;
    if (tier.total !== oldTotal) {
      notes.push(`Level ${level} slots are ${tier.total} on the sheet, not the old table's ${oldTotal}, so they were left alone.`);
      continue;
    }
    if (tier.used > newTotal) {
      notes.push(`Level ${level} has ${tier.used} used, above the new total of ${newTotal}. Used pips were not deleted.`);
      continue;
    }
    tier.total = newTotal;
    changed = true;
  }
  return { slots: next.filter((tier) => tier.total > 0 || tier.used > 0), notes, changed };
}

function lowerPact(current: SlotTier[], from: PactSlots, to: PactSlots): SlotLowering {
  const next = copySlots(current);
  const source = next.find((tier) => tier.level === from.slotLevel);
  if (!source) {
    return { slots: next, notes: ["No pact slot at the old slot level was found, so slots were left alone."], changed: false };
  }
  if (source.total !== from.count) {
    return { slots: next, notes: [`Pact slots are ${source.total}, not the old table's ${from.count}, so they were left alone.`], changed: false };
  }
  if (source.used > to.count) {
    return { slots: next, notes: [`${source.used} pact slots are used, above the new total of ${to.count}. Used pips were not deleted.`], changed: false };
  }
  const dest = next.find((tier) => tier.level === to.slotLevel && tier !== source);
  if (dest) {
    return { slots: next, notes: ["The old and new pact slot levels are both already on the sheet, so the tier was left alone."], changed: false };
  }
  source.level = to.slotLevel;
  source.total = to.count;
  return { slots: next.sort((a, b) => a.level - b.level), notes: [], changed: true };
}

export function slotsDiffer(current: SlotTier[], raised: SlotTier[]): boolean {
  if (current.length !== raised.length) return true;
  return raised.some((tier) => {
    const old = current.find((row) => row.level === tier.level);
    return !old || old.total !== tier.total;
  });
}

export function highestSlotLevel(row: ClassLevelRow | undefined): number {
  if (!row) return 0;
  let highest = 0;
  for (const tier of row.slots) if (tier.total > 0 && tier.level > highest) highest = tier.level;
  if (row.pact && row.pact.count > 0) highest = Math.max(highest, row.pact.slotLevel);
  return highest;
}

export function openedSlotLevel(from: ClassLevelRow | undefined, to: ClassLevelRow | undefined): number | null {
  if (!to) return null;
  if (to.pact && (!from?.pact || to.pact.slotLevel > from.pact.slotLevel)) return to.pact.slotLevel;
  let opened: number | null = null;
  for (const tier of to.slots) {
    const old = from?.slots.find((row) => row.level === tier.level)?.total ?? 0;
    if (tier.total > 0 && old <= 0) opened = tier.level;
  }
  return opened;
}

export function countedSpells<T extends { name?: string; tag?: string }>(classId: string, className: string, cards: T[], kind: "cantrip" | "prepared"): T[] {
  if (classId === "sorcerer") return kind === "cantrip" ? sorcererCantrips(cards) : sorcererPrepared(cards);
  const tagHit = new RegExp(`\\b${className}\\b`, "i");
  return cards.filter((card) => {
    const name = (card.name || "").trim();
    if (!name) return false;
    const tag = card.tag || "";
    if (OTHER_FEATURE_TAG.test(tag)) return false;
    if (!tag.trim()) return true;
    return tagHit.test(tag);
  });
}

/** Class-list spells are offered by name. Spells from another feature are left out by their tag, not by this list. */
export function excludedSpellName(_classId: string, _kind: "cantrip" | "prepared", _name: string): boolean {
  return false;
}

export function spellsFromLists(listIds: string[], minLevel: number, maxLevel: number, exact: number | null): ClassSpellRef[] {
  const seen = new Set<string>();
  const spells: ClassSpellRef[] = [];
  for (const id of listIds) {
    const def = classById(id);
    if (!def) continue;
    for (const spell of def.spells) {
      if (exact != null && spell.level !== exact) continue;
      if (exact == null && (spell.level < minLevel || spell.level > maxLevel)) continue;
      const key = spell.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      spells.push(spell);
    }
  }
  return spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

export function makeSpellCard(
  name: string,
  className: string,
  level: number,
  abilities: { key: string; score: number }[],
  proficiency: number,
  ability: AbilityKey | null,
): LevelUpSpellCard | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const roll = knownSpellRoll(trimmed);
  const bonus = roll?.attack && ability ? fmtMod(proficiency + mod(abilityScore(abilities, ability))) : "";
  return {
    name: trimmed,
    tag: className,
    info: "",
    bonus,
    damage: roll?.damage || "",
    level,
    free: 0,
    freeUsed: 0,
  };
}

export function spellLevelOnList(def: ClassDef, name: string, fallback: number): number {
  const hit = def.spells.find((spell) => spell.name.toLowerCase() === name.trim().toLowerCase());
  return hit ? hit.level : fallback;
}

/**
 * Spell level for a choice that names a level per grant.
 * A 6th-level arcanum picked at 13 stays 6th. Between grants, the last grant still applies.
 */
export function spellChoiceLevel(def: ClassDef, choice: ChoiceDef, name: string, level: number): number {
  if (choice.spellLevel != null) return choice.spellLevel;
  const grants = Object.entries(choice.spellLevelByGrant)
    .filter(([grantLevel]) => Number(grantLevel) <= level)
    .map(([, spellLevel]) => spellLevel);
  if (grants.length === 0) return spellLevelOnList(def, name, 1);
  const listed = spellLevelOnList(def, name, -1);
  if (grants.includes(listed)) return listed;
  const exact = choice.spellLevelByGrant[String(level)];
  if (exact != null) return exact;
  return grants[grants.length - 1];
}

function grantApplies(grant: ChoiceGrant, subclass: string): boolean {
  if (!grant.requiresSubclass) return true;
  return grant.requiresSubclass.toLowerCase() === subclass.trim().toLowerCase();
}

export function allowedCount(def: ClassDef, choice: ChoiceDef, level: number, subclass: string): number {
  if (choice.resource) {
    const row = levelRow(def, level);
    const n = Number(row?.resources[choice.resource]);
    return Number.isFinite(n) ? n : 0;
  }
  let count = 0;
  for (const grant of choice.grants) {
    if (grant.level > level || !grantApplies(grant, subclass)) continue;
    count = Math.max(count, grant.count);
  }
  return count;
}

export function originLevel(def: ClassDef, choice: ChoiceDef, index: number, subclass: string): number {
  if (choice.resource) {
    const row = def.levels.find((entry) => Number(entry.resources[choice.resource]) > index);
    return row ? row.level : 1;
  }
  const grants = choice.grants.filter((grant) => grantApplies(grant, subclass)).sort((a, b) => a.level - b.level);
  for (const grant of grants) if (index < grant.count) return grant.level;
  return grants.length ? grants[grants.length - 1].level : 1;
}

function listFor(choices: CharacterChoices, choice: ChoiceDef): GainedPick[] {
  if ((LIST_KEYS as readonly string[]).includes(choice.storage)) return choices[choice.storage as ListKey];
  return choices.picks[choice.id] || [];
}

export function selectedNames(choices: CharacterChoices, choice: ChoiceDef): string[] {
  if (choice.storage === "subclass") return choices.subclass ? [choices.subclass] : [];
  return listFor(choices, choice).map((pick) => pick.name);
}

export function picksGainedAt(choices: CharacterChoices, choice: ChoiceDef, level: number): GainedPick[] {
  if (choice.storage === "subclass") {
    return choices.subclass && choices.subclassGainedAt === level ? [{ name: choices.subclass, gainedAt: level }] : [];
  }
  return listFor(choices, choice).filter((pick) => pick.gainedAt === level);
}

export function choiceOptions(def: ClassDef, choice: ChoiceDef, level: number): ChoiceOption[] {
  if (choice.optionSource === "weapons") {
    return catalog.weapons
      .filter((weapon) => choice.weaponFilter !== "melee" || weapon.melee)
      .map((weapon) => ({ name: weapon.name, detail: weapon.melee ? "Melee" : "Ranged", minLevel: 1 }));
  }
  if (choice.optionSource === "skills") {
    const names = choice.classSkills.length > 0 ? choice.classSkills : SKILL_LIST;
    return names.map((name) => ({ name, detail: "Skill", minLevel: 1 }));
  }
  if (choice.optionSource === "languages") {
    return LANGUAGE_LIST.map((name) => ({ name, detail: "Language", minLevel: 1 }));
  }
  if (choice.optionSource === "spells") {
    const exact = choice.spellLevel ?? choice.spellLevelByGrant[String(level)] ?? null;
    const reached = Object.entries(choice.spellLevelByGrant)
      .filter(([grantLevel]) => Number(grantLevel) <= level)
      .map(([, spellLevel]) => spellLevel);
    const row = levelRow(def, level);
    const max = highestSlotLevel(row);
    const min = choice.id === "magicalDiscoveries" ? 0 : 1;
    const lists = choice.spellLists.length ? choice.spellLists : [def.id];
    if (reached.length > 0 && choice.spellLevel == null) {
      return reached.flatMap((spellLevel) =>
        spellsFromLists(lists, spellLevel, spellLevel, spellLevel).map((spell) => ({
          name: spell.name,
          detail: `Level ${spell.level}`,
          minLevel: 1,
        })),
      );
    }
    return spellsFromLists(lists, exact == null ? min : exact, exact == null ? Math.max(max, min) : exact, exact).map((spell) => ({
      name: spell.name,
      detail: spell.level === 0 ? "Cantrip" : `Level ${spell.level}`,
      minLevel: 1,
    }));
  }
  return choice.options.filter((option) => (option.minLevel || 1) <= level);
}

function styleChoice(id: string, label: string, listId: string, level: number): ChoiceDef {
  return {
    id,
    label,
    storage: "picks",
    single: false,
    custom: true,
    replaceOnLevel: false,
    resource: "",
    optionSource: "spells",
    weaponFilter: "any",
    grants: [{ level, count: 2 }],
    options: [],
    classSkills: [],
    spellLists: [listId],
    spellLevel: 0,
    spellLevelByGrant: {},
    note: "These cantrips count as spells of your class.",
  };
}

export function activeChoices(def: ClassDef, choices: CharacterChoices, level: number): ChoiceDef[] {
  const styles = choices.fightingStyle.map((pick) => pick.name.toLowerCase());
  const extra: ChoiceDef[] = [];
  if (styles.includes("blessed warrior")) extra.push(styleChoice("blessedWarrior", "Blessed Warrior cantrips", "cleric", 2));
  if (styles.includes("druidic warrior")) extra.push(styleChoice("druidicWarrior", "Druidic Warrior cantrips", "druid", 2));
  return [...def.choices, ...extra].filter((choice) => allowedCount(def, choice, level, choices.subclass) > 0);
}

export function choiceGaps(def: ClassDef, choices: CharacterChoices, level: number): ChoiceDef[] {
  return activeChoices(def, choices, level).filter((choice) => selectedNames(choices, choice).length < allowedCount(def, choice, level, choices.subclass));
}

export function writeChoice(choices: CharacterChoices, def: ClassDef, choice: ChoiceDef, names: string[], level: number): void {
  const unique = choice.single ? names.slice(0, 1) : names;
  if (choice.storage === "subclass") {
    const name = unique[0] || "";
    if (!name) {
      choices.subclass = "";
      choices.subclassGainedAt = 0;
      return;
    }
    if (choices.subclass.toLowerCase() !== name.toLowerCase()) choices.subclassGainedAt = level;
    choices.subclass = name;
    choices.classId = choices.classId || def.id;
    return;
  }
  const existing = listFor(choices, choice);
  const next = unique.map((name, index) => {
    const prior = existing.find((pick) => pick.name.toLowerCase() === name.toLowerCase());
    if (prior) return prior;
    return { name, gainedAt: originLevel(def, choice, index, choices.subclass) };
  });
  if ((LIST_KEYS as readonly string[]).includes(choice.storage)) choices[choice.storage as ListKey] = next;
  else choices.picks[choice.id] = next;
}

export function removeGained(choices: CharacterChoices, choice: ChoiceDef, name: string, level: number): void {
  if (choice.storage === "subclass") {
    if (choices.subclassGainedAt === level && choices.subclass.toLowerCase() === name.toLowerCase()) {
      choices.subclass = "";
      choices.subclassGainedAt = 0;
    }
    return;
  }
  const next = listFor(choices, choice).filter((pick) => !(pick.gainedAt === level && pick.name.toLowerCase() === name.toLowerCase()));
  if ((LIST_KEYS as readonly string[]).includes(choice.storage)) choices[choice.storage as ListKey] = next;
  else choices.picks[choice.id] = next;
}

export function choiceSummary(choices: CharacterChoices): string[] {
  const lines: string[] = [];
  const species = speciesById(choices.species);
  if (species) {
    const lineage = lineageLabel(species.id, choices.speciesLineage);
    lines.push(`Species: ${species.name}${lineage ? ` (${lineage})` : ""}`);
  }
  if (choices.subclass) lines.push(`Subclass: ${choices.subclass}`);
  const pairs: [string, GainedPick[]][] = [
    ["Metamagic", choices.metamagic],
    ["Fighting style", choices.fightingStyle],
    ["Expertise", choices.expertise],
    ["Invocations", choices.invocations],
    ["Weapon mastery", choices.weaponMastery],
  ];
  for (const [label, picks] of pairs) {
    if (picks.length) lines.push(`${label}: ${picks.map((pick) => pick.name).join(", ")}`);
  }
  for (const [key, picks] of Object.entries(choices.picks)) {
    if (!picks.length || key === "addedCantrips" || key === "addedPrepared" || key === "feats") continue;
    if (key === ABILITY_INCREASE_KEY) {
      for (const pick of picks) lines.push(`Ability scores at level ${pick.gainedAt}: ${pick.name}`);
      continue;
    }
    lines.push(`${key.replace(/([A-Z])/g, " $1")}: ${picks.map((pick) => pick.name).join(", ")}`);
  }
  return lines;
}

export function rememberAddedSpell(choices: CharacterChoices, kind: "cantrip" | "prepared", name: string, level: number): void {
  const key = kind === "cantrip" ? "addedCantrips" : "addedPrepared";
  const list = choices.picks[key] || [];
  if (list.some((pick) => pick.name.toLowerCase() === name.toLowerCase() && pick.gainedAt === level)) return;
  choices.picks[key] = [...list, { name, gainedAt: level }];
}
