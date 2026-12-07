import equipmentData from "../public/data/srd-equipment.json";
import {
  ABILITY_LABEL,
  classById,
  featuresForLevel,
  levelRow,
  readChoices,
  type AbilityKey,
  type CharacterChoices,
  type ClassDef,
  type ClassFeature,
} from "./classes";
import { gearCatalogFromEquipment, gearItemFromName, type GearItem } from "./gear";
import { speciesById, speciesClassSubtitle } from "./species";
import { SKILL_ABILITY, SKILL_LIST, abilityScore, characterLevel, derivedInit, derivedSkillVal, detectSheetClass, fmtMod, jackOfAllTradesBonus, mod, noteJackOfAllTrades, parseModifier } from "./sheet";

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const ABILITY_ORDER: AbilityKey[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

export type StartingItem = { name: string; qty?: number };

export type StartingOption = {
  id: string;
  label: string;
  gold: number;
  items: StartingItem[];
  note: string;
};

export type CreationProfile = {
  saves: AbilityKey[];
  /** Empty means any skill on the sheet list. */
  skills: string[];
  skillCount: number;
  /** Languages the class itself grants, besides Common. */
  languages: string[];
  options: StartingOption[];
};

export type CreationAttack = { name: string; bonus: string; damage: string; range?: string };

type EquipmentRow = {
  kind?: string;
  name?: string;
  category?: string;
  damage?: string;
  properties?: string;
  range?: string;
  ac?: string;
};

const equipmentCatalog = gearCatalogFromEquipment(equipmentData);
const equipmentByName = new Map<string, EquipmentRow>();
for (const entry of equipmentData as EquipmentRow[]) {
  if (entry && typeof entry.name === "string") equipmentByName.set(entry.name.toLowerCase(), entry);
}

const PROFILES: Record<string, CreationProfile> = {
  barbarian: {
    saves: ["STR", "CON"],
    skills: ["Animal Handling", "Athletics", "Intimidation", "Nature", "Perception", "Survival"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Greataxe, 4 Handaxes, Explorer's Pack, and 15 GP", 15, [
        item("Greataxe"),
        item("Handaxe", 4),
        item("Explorer's Pack"),
      ], ""),
      gold("B", "75 GP", 75),
    ],
  },
  bard: {
    saves: ["DEX", "CHA"],
    skills: [],
    skillCount: 3,
    languages: [],
    options: [
      pack("A", "Leather Armor, 2 Daggers, a musical instrument, Entertainer's Pack, and 19 GP", 19, [
        item("Leather Armor"),
        item("Dagger", 2),
        item("Musical Instrument"),
        item("Entertainer's Pack"),
      ], "Rename Musical Instrument in the bag to the one you play."),
      gold("B", "90 GP", 90),
    ],
  },
  cleric: {
    saves: ["WIS", "CHA"],
    skills: ["History", "Insight", "Medicine", "Persuasion", "Religion"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, and 7 GP", 7, [
        item("Chain Shirt"),
        item("Shield"),
        item("Mace"),
        item("Holy Symbol"),
        item("Priest's Pack"),
      ], ""),
      gold("B", "110 GP", 110),
    ],
  },
  druid: {
    saves: ["INT", "WIS"],
    skills: ["Animal Handling", "Arcana", "Insight", "Medicine", "Nature", "Perception", "Religion", "Survival"],
    skillCount: 2,
    languages: ["Druidic"],
    options: [
      pack("A", "Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, and 9 GP", 9, [
        item("Leather Armor"),
        item("Shield"),
        item("Sickle"),
        item("Quarterstaff"),
        item("Explorer's Pack"),
        item("Herbalism Kit"),
      ], "The Quarterstaff is the druidic focus."),
      gold("B", "50 GP", 50),
    ],
  },
  fighter: {
    saves: ["STR", "CON"],
    skills: ["Acrobatics", "Animal Handling", "Athletics", "History", "Insight", "Intimidation", "Persuasion", "Perception", "Survival"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer's Pack, and 4 GP", 4, [
        item("Chain Mail"),
        item("Greatsword"),
        item("Flail"),
        item("Javelin", 8),
        item("Dungeoneer's Pack"),
      ], "Strength kit."),
      pack("B", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, and 11 GP", 11, [
        item("Studded Leather Armor"),
        item("Scimitar"),
        item("Shortsword"),
        item("Longbow"),
        item("Arrows", 20),
        item("Quiver"),
        item("Dungeoneer's Pack"),
      ], "Dexterity kit."),
      gold("C", "155 GP", 155),
    ],
  },
  monk: {
    saves: ["STR", "DEX"],
    skills: ["Acrobatics", "Athletics", "History", "Insight", "Religion", "Stealth"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Spear, 5 Daggers, an artisan's tool or musical instrument, Explorer's Pack, and 11 GP", 11, [
        item("Spear"),
        item("Dagger", 5),
        item("Artisan's Tools"),
        item("Explorer's Pack"),
      ], "Rename Artisan's Tools in the bag if you chose a musical instrument instead."),
      gold("B", "50 GP", 50),
    ],
  },
  paladin: {
    saves: ["WIS", "CHA"],
    skills: ["Athletics", "Insight", "Intimidation", "Medicine", "Persuasion", "Religion"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Chain Mail, Shield, Longsword, 6 Javelins, Holy Symbol, Priest's Pack, and 9 GP", 9, [
        item("Chain Mail"),
        item("Shield"),
        item("Longsword"),
        item("Javelin", 6),
        item("Holy Symbol"),
        item("Priest's Pack"),
      ], ""),
      gold("B", "150 GP", 150),
    ],
  },
  ranger: {
    saves: ["STR", "DEX"],
    skills: ["Animal Handling", "Athletics", "Insight", "Investigation", "Nature", "Perception", "Stealth", "Survival"],
    skillCount: 3,
    languages: [],
    options: [
      pack("A", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus, Explorer's Pack, and 7 GP", 7, [
        item("Studded Leather Armor"),
        item("Scimitar"),
        item("Shortsword"),
        item("Longbow"),
        item("Arrows", 20),
        item("Quiver"),
        item("Druidic Focus"),
        item("Explorer's Pack"),
      ], ""),
      gold("B", "150 GP", 150),
    ],
  },
  rogue: {
    saves: ["DEX", "INT"],
    skills: ["Acrobatics", "Athletics", "Deception", "Insight", "Intimidation", "Investigation", "Perception", "Persuasion", "Sleight of Hand", "Stealth"],
    skillCount: 4,
    languages: ["Thieves' Cant"],
    options: [
      pack("A", "Leather Armor, 2 Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, and 8 GP", 8, [
        item("Leather Armor"),
        item("Dagger", 2),
        item("Shortsword"),
        item("Shortbow"),
        item("Arrows", 20),
        item("Quiver"),
        item("Thieves' Tools"),
        item("Burglar's Pack"),
      ], ""),
      gold("B", "100 GP", 100),
    ],
  },
  sorcerer: {
    saves: ["CON", "CHA"],
    skills: ["Arcana", "Deception", "Insight", "Intimidation", "Persuasion", "Religion"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Spear, 2 Daggers, Arcane Focus (crystal), Dungeoneer's Pack, and 28 GP", 28, [
        item("Spear"),
        item("Dagger", 2),
        item("Arcane Focus (crystal)"),
        item("Dungeoneer's Pack"),
      ], ""),
      gold("B", "50 GP", 50),
    ],
  },
  warlock: {
    saves: ["WIS", "CHA"],
    skills: ["Arcana", "Deception", "History", "Intimidation", "Investigation", "Nature", "Religion"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "Leather Armor, Sickle, 2 Daggers, Arcane Focus (orb), Book, Scholar's Pack, and 15 GP", 15, [
        item("Leather Armor"),
        item("Sickle"),
        item("Dagger", 2),
        item("Arcane Focus (orb)"),
        item("Book"),
        item("Scholar's Pack"),
      ], ""),
      gold("B", "100 GP", 100),
    ],
  },
  wizard: {
    saves: ["INT", "WIS"],
    skills: ["Arcana", "History", "Insight", "Investigation", "Medicine", "Nature", "Religion"],
    skillCount: 2,
    languages: [],
    options: [
      pack("A", "2 Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, and 5 GP", 5, [
        item("Dagger", 2),
        item("Quarterstaff"),
        item("Robe"),
        item("Spellbook"),
        item("Scholar's Pack"),
      ], "The Quarterstaff is the arcane focus."),
      gold("B", "55 GP", 55),
    ],
  },
};

const REMEMBER: Record<string, string> = {
  "barbarian:Unarmored Defense": "While you wear no armor, AC is 10 + your Dexterity modifier + your Constitution modifier. A shield still counts.",
  "bard:Bardic Inspiration": "Bonus Action, give a d6 to a creature within 60 feet. Uses equal your Charisma modifier (minimum 1), regained on a Long Rest.",
  "druid:Druidic": "You know Druidic, and Speak with Animals is always prepared.",
  "fighter:Second Wind": "Bonus Action: regain 1d10 + your Fighter level Hit Points. Two uses. One use returns on a Short Rest.",
  "monk:Martial Arts": "Unarmed or using only monk weapons, and no armor or shield: a bonus unarmed strike, a d6 damage die, and you may use Dexterity for the attack.",
  "monk:Unarmored Defense": "While you wear no armor and no shield, AC is 10 + your Dexterity modifier + your Wisdom modifier.",
  "paladin:Lay On Hands": "A healing pool equal to five times your Paladin level. Spend it as a Bonus Action by touch. It refills on a Long Rest.",
  "ranger:Favored Enemy": "Hunter's Mark is always prepared. You can cast it twice without a spell slot, and those uses return on a Long Rest.",
  "rogue:Thieves' Cant": "You know Thieves' Cant and one other language of your choice.",
  "sorcerer:Innate Sorcery": "Bonus Action for 1 minute: Sorcerer spell save DC +1 and Advantage on Sorcerer spell attacks. Two uses, regained on a Long Rest.",
  "wizard:Ritual Adept": "You can cast a ritual from your spellbook without preparing it. You must read the book.",
  "wizard:Arcane Recovery": "Once per Long Rest, when you finish a Short Rest, recover spell slots whose levels add up to half your Wizard level (round up). None can be level 6 or higher.",
};

function item(name: string, qty?: number): StartingItem {
  return qty != null && qty > 1 ? { name, qty } : { name };
}

function pack(id: string, label: string, goldAmount: number, items: StartingItem[], note: string): StartingOption {
  return { id, label, gold: goldAmount, items, note };
}

function gold(id: string, label: string, goldAmount: number): StartingOption {
  return { id, label, gold: goldAmount, items: [], note: "" };
}

export function creationProfile(classId: string): CreationProfile | undefined {
  return PROFILES[classId];
}

/** The class list stays whole. A species skill is already proficient and does not remove names or lower the choose-N count. */
export function classSkillOffer(profile: CreationProfile, granted: string[]): { count: number; options: string[]; grantedOnList: string[] } {
  const base = profile.skills.length > 0 ? profile.skills : SKILL_LIST;
  const grantedOnList = granted.filter((name) => base.some((option) => option.toLowerCase() === name.toLowerCase()));
  return {
    count: profile.skillCount,
    options: [...base],
    grantedOnList,
  };
}

export function opensCreator(data: Parameters<typeof sheetNeedsCreation>[0], from: number): boolean {
  return from < 1 && sheetNeedsCreation(data);
}

export function standardArray(): number[] {
  return [...STANDARD_ARRAY];
}

export function roll4d6DropLowest(rng: () => number): number {
  const dice = [0, 1, 2, 3].map(() => 1 + Math.floor(rng() * 6));
  dice.sort((a, b) => a - b);
  return dice[1] + dice[2] + dice[3];
}

export function rollAbilitySet(rng: () => number): number[] {
  return [0, 1, 2, 3, 4, 5].map(() => roll4d6DropLowest(rng));
}

export function suggestedPlacement(primaries: AbilityKey[], pool: number[]): AbilityKey[] {
  const targets: AbilityKey[] = [];
  const push = (key: AbilityKey) => {
    if (!targets.includes(key)) targets.push(key);
  };
  if (primaries[0]) push(primaries[0]);
  push("CON");
  for (const key of primaries) push(key);
  for (const key of ABILITY_ORDER) push(key);
  const ranked = pool
    .map((score, index) => ({ score, index }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const slots: AbilityKey[] = Array.from({ length: pool.length }, () => "STR");
  ranked.forEach((entry, rank) => {
    slots[entry.index] = targets[rank] || ABILITY_ORDER[rank] || "STR";
  });
  return slots;
}

export function assignmentFromSlots(pool: number[], slots: string[]): Record<AbilityKey, number> | null {
  if (pool.length !== ABILITY_ORDER.length || slots.length !== pool.length) return null;
  if (new Set(slots).size !== slots.length) return null;
  const scores = {} as Record<AbilityKey, number>;
  slots.forEach((key, index) => {
    if (!ABILITY_ORDER.includes(key as AbilityKey)) return;
    scores[key as AbilityKey] = pool[index];
  });
  if (ABILITY_ORDER.some((key) => !Number.isFinite(scores[key]))) return null;
  return scores;
}

export function assignAbilityScores<T extends { key: string; score: number }>(
  abilities: T[],
  scores: Partial<Record<string, number>>,
): T[] {
  return abilities.map((ability) => {
    const next = scores[ability.key];
    if (!Number.isFinite(next)) return { ...ability };
    return { ...ability, score: Math.floor(next as number) };
  });
}

export function applySavingThrows<T extends { key: string; save?: boolean }>(abilities: T[], saves: string[]): T[] {
  const wanted = new Set(saves);
  return abilities.map((ability) => (wanted.has(ability.key) ? { ...ability, save: true } : { ...ability }));
}

const PLACEHOLDER_SKILL = /^(skill|new skill)$/i;

type SkillRow = {
  name: string;
  val?: string;
  proficient?: boolean;
  expertise?: boolean;
  override?: boolean;
  source?: string;
};

/** Every standard skill stays on the sheet. Placeholder rows are dropped. Extras the player added stay after the standard list. */
export function ensureStandardSkills<T extends SkillRow>(skills: T[]): T[] {
  const extras: T[] = [];
  const byName = new Map<string, T>();
  for (const skill of skills || []) {
    const name = (skill.name || "").trim();
    if (!name || PLACEHOLDER_SKILL.test(name)) continue;
    const standard = SKILL_LIST.find((entry) => entry.toLowerCase() === name.toLowerCase());
    if (!standard) {
      extras.push(skill);
      continue;
    }
    if (!byName.has(standard.toLowerCase())) byName.set(standard.toLowerCase(), { ...skill, name: standard });
  }
  const standardRows = SKILL_LIST.map((name) => {
    const existing = byName.get(name.toLowerCase());
    if (existing) return existing;
    return { name, val: "+0", proficient: false, override: false } as T;
  });
  return [...standardRows, ...extras];
}

export function applySkillProficiencies<T extends SkillRow>(skills: T[], names: string[]): T[] {
  const chosen = new Set(names.map((name) => name.toLowerCase()));
  return ensureStandardSkills(skills).map((skill) => {
    if (!chosen.has(skill.name.toLowerCase())) return skill;
    return { ...skill, proficient: true, override: false };
  });
}

export function applyLanguages(current: string[], added: string[]): string[] {
  const next = current.filter((name) => name.trim());
  const has = (name: string) => next.some((lang) => lang.toLowerCase() === name.toLowerCase());
  if (!has("Common")) next.unshift("Common");
  for (const name of added) {
    const trimmed = name.trim();
    if (!trimmed || has(trimmed)) continue;
    next.push(trimmed);
  }
  return next;
}

function spellcastingLine(def: ClassDef): string {
  const row = levelRow(def, 1);
  const ability = def.spellcastingAbility ? ABILITY_LABEL[def.spellcastingAbility] : "";
  const parts: string[] = [];
  if (row?.cantrips) parts.push(`${row.cantrips} cantrips`);
  if (row?.prepared) parts.push(`${row.prepared} prepared spells`);
  const count = parts.length ? `${parts.join(" and ")}.` : "";
  const casting = ability ? `${ability} is the spellcasting ability.` : "";
  const pact = row?.pact ? `${row.pact.count} pact slot of level ${row.pact.slotLevel}.` : "";
  return [count, casting, pact].filter(Boolean).join(" ");
}

function rememberLine(def: ClassDef, feature: ClassFeature): string {
  if (feature.name === "Spellcasting" || feature.name === "Pact Magic") return spellcastingLine(def);
  return REMEMBER[`${def.id}:${feature.name}`] || feature.nextStep;
}

export function levelOneFeatureNotes(def: ClassDef): { title: string; body: string }[] {
  return featuresForLevel(def, 1, "").map((feature) => ({
    title: feature.name,
    body: rememberLine(def, feature),
  }));
}

const PLACEHOLDER_TRAIT = /^(new trait)$/i;

export function mergeLevelOneTraits(
  traits: { title: string; body: string }[],
  additions: { title: string; body: string }[],
): { title: string; body: string }[] {
  const placeholder = traits.length === 1 && PLACEHOLDER_TRAIT.test(traits[0].title.trim());
  const base = placeholder ? [] : traits.map((trait) => ({ title: trait.title, body: trait.body }));
  for (const addition of additions) {
    if (base.some((trait) => trait.title.toLowerCase() === addition.title.toLowerCase())) continue;
    base.push({ title: addition.title, body: addition.body });
  }
  return base;
}

function damageDice(damage: string): string {
  const match = damage.match(/\d+d\d+/i);
  return match ? match[0].toLowerCase() : damage.trim();
}

function higherOfStrengthOrDexterity(abilities: { key: string; score: number }[]): AbilityKey {
  const strength = abilityScore(abilities, "STR");
  const dexterity = abilityScore(abilities, "DEX");
  if (dexterity > strength) return "DEX";
  if (strength > dexterity) return "STR";
  return "DEX";
}

export function weaponAttackAbility(name: string, abilities: { key: string; score: number }[], martialArts = false): AbilityKey {
  if (martialArts) return higherOfStrengthOrDexterity(abilities);
  const row = equipmentByName.get(name.trim().toLowerCase());
  const properties = row?.properties || "";
  const finesse = /finesse/i.test(properties);
  const ranged = row?.range === "Ranged";
  if (finesse) return higherOfStrengthOrDexterity(abilities);
  if (ranged) return "DEX";
  return "STR";
}

export type WeaponAttackContext = {
  classId?: string;
  level?: number | null;
  gear?: unknown;
  fightingStyles?: string[];
};

function styleChosen(styles: string[] | undefined, name: string): boolean {
  const key = name.toLowerCase();
  return (styles || []).some((style) => style.trim().toLowerCase() === key);
}

function isUnarmedName(name: string): boolean {
  return /^unarmed( strike)?$/i.test(name.trim());
}

/** Simple melee weapons, and martial melee weapons with the Light property. */
function isMonkWeapon(row: EquipmentRow): boolean {
  if (row.range !== "Melee") return false;
  if (/^simple$/i.test(row.category || "")) return true;
  return /^martial$/i.test(row.category || "") && /light/i.test(row.properties || "");
}

function monkQualifies(context: WeaponAttackContext | undefined): boolean {
  if (context?.classId !== "monk") return false;
  const worn = wornPieces(context.gear);
  return !worn.armor && !worn.shield;
}

function dieValue(dice: string): number {
  const match = /^(\d*)d(\d+)$/i.exec(dice);
  if (!match) return 0;
  return (Number(match[1]) || 1) * Number(match[2]);
}

function martialArtsDie(level: number | null | undefined): string {
  if (level == null) return "";
  const monk = classById("monk");
  if (!monk) return "";
  const die = levelRow(monk, level)?.resources["Martial Arts"] || "";
  return /^\d+d\d+$/i.test(die) ? die.toLowerCase() : "";
}

function attackDamage(dice: string, modifier: number): string {
  if (!dice) return "";
  return modifier === 0 ? dice : `${dice}${fmtMod(modifier)}`;
}

export function attackForWeapon(
  name: string,
  abilities: { key: string; score: number }[],
  proficiency: number,
  context?: WeaponAttackContext,
): CreationAttack | null {
  const martial = monkQualifies(context);
  if (isUnarmedName(name)) {
    if (!martial) return null;
    const ability = higherOfStrengthOrDexterity(abilities);
    const modifier = mod(abilityScore(abilities, ability));
    const dice = martialArtsDie(context?.level) || "1d6";
    return {
      name: "Unarmed Strike",
      bonus: fmtMod(proficiency + modifier),
      damage: attackDamage(dice, modifier),
      range: "Melee",
    };
  }
  const row = equipmentByName.get(name.trim().toLowerCase());
  if (!row || row.kind !== "weapon") return null;
  const monkWeapon = martial && isMonkWeapon(row);
  const ability = weaponAttackAbility(name, abilities, monkWeapon);
  const modifier = mod(abilityScore(abilities, ability));
  let dice = damageDice(row.damage || "");
  if (monkWeapon) {
    const arts = martialArtsDie(context?.level);
    if (arts && dieValue(arts) > dieValue(dice)) dice = arts;
  }
  const archery = styleChosen(context?.fightingStyles, "archery") && row.range === "Ranged" ? 2 : 0;
  return {
    name: row.name || name,
    bonus: fmtMod(proficiency + modifier + archery),
    damage: attackDamage(dice, modifier),
    range: row.range || "",
  };
}

export function applyStartingPackage(
  option: StartingOption,
  abilities: { key: string; score: number }[],
  proficiency: number,
): { gear: GearItem[]; attacks: CreationAttack[]; gold: number } {
  const gear: GearItem[] = [];
  const attacks: CreationAttack[] = [];
  for (const entry of option.items) {
    const raw = entry.qty && entry.qty > 1 ? `${entry.qty} ${entry.name}` : entry.name;
    const gearItem = gearItemFromName(raw, equipmentCatalog);
    if (!gearItem) continue;
    if (gearItem.category === "weapon" || gearItem.category === "armor") gearItem.equipped = true;
    gear.push(gearItem);
    if (gearItem.category !== "weapon") continue;
    const attack = attackForWeapon(gearItem.name, abilities, proficiency);
    if (!attack) continue;
    if (attacks.some((row) => row.name.toLowerCase() === attack.name.toLowerCase())) continue;
    attacks.push(attack);
  }
  return { gear, attacks, gold: option.gold };
}

type ArmorSheet = {
  subtitle?: string;
  level?: unknown;
  traits?: { title?: string; body?: string }[];
  cantrips?: { name?: string; tag?: string }[];
  prepared?: { name?: string; tag?: string }[];
  choices?: CharacterChoices;
  abilities?: { key: string; score: number }[];
  gear?: unknown;
  vitals: { ac: number; level?: unknown; prof?: number; init?: string; initOverride?: boolean };
  skills?: SkillRow[];
};

function sheetClassId(data: ArmorSheet): string {
  const detected = detectSheetClass(data);
  return detected === "unknown" || detected === "ambiguous" ? "" : detected;
}

function namedGear(entry: unknown): { name: string; equipped: boolean } | null {
  if (typeof entry === "string") {
    const name = entry.trim();
    return name ? { name, equipped: false } : null;
  }
  if (!entry || typeof entry !== "object" || !("name" in entry) || typeof entry.name !== "string") return null;
  const name = entry.name.trim();
  if (!name) return null;
  return { name, equipped: "equipped" in entry && entry.equipped === true };
}

function wornPieces(gear: unknown): { armor: string | null; shield: boolean } {
  const items = Array.isArray(gear) ? gear : [];
  let armor: string | null = null;
  let shield = false;
  for (const entry of items) {
    const row = namedGear(entry);
    if (!row?.equipped) continue;
    if (row.name.toLowerCase() === "shield") {
      shield = true;
      continue;
    }
    const equip = equipmentByName.get(row.name.toLowerCase());
    if (equip?.kind === "armor" && !armor) armor = equip.name || row.name;
  }
  return { armor, shield };
}

function armorClassFromText(acText: string, dexMod: number): number | null {
  const text = acText.trim();
  const baseMatch = text.match(/^(\d+)/);
  if (!baseMatch) return null;
  let total = Number(baseMatch[1]);
  if (/dex/i.test(text)) {
    let bonus = dexMod;
    const maxMatch = text.match(/max\s+(\d+)/i);
    if (maxMatch) bonus = Math.min(bonus, Number(maxMatch[1]));
    total += bonus;
  }
  return total;
}

/** Barbarian: 10 + Dex + Con, and a shield still counts. Monk: 10 + Dex + Wis, with no armor and no shield. */
export function unarmoredDefenseAc(
  classId: string,
  abilities: { key: string; score: number }[],
  gear: unknown,
): number | null {
  const worn = wornPieces(gear);
  if (worn.armor) return null;
  const dex = mod(abilityScore(abilities, "DEX"));
  if (classId === "barbarian") return 10 + dex + mod(abilityScore(abilities, "CON")) + (worn.shield ? 2 : 0);
  if (classId === "monk" && !worn.shield) return 10 + dex + mod(abilityScore(abilities, "WIS"));
  return null;
}

/**
 * Worn armor plus Dexterity (capped where the armor says so) and a shield.
 * Without armor: Unarmored Defense, Draconic Resilience, or 10 + Dexterity.
 */
function defenseBonus(armorName: string | null, fightingStyles: string[]): number {
  if (!armorName || !styleChosen(fightingStyles, "defense")) return 0;
  const category = equipmentByName.get(armorName.toLowerCase())?.category || "";
  return /^(light|medium|heavy)$/i.test(category) ? 1 : 0;
}

export function formulaArmorClass(
  classId: string,
  abilities: { key: string; score: number }[],
  gear: unknown,
  subclass = "",
  fightingStyles: string[] = [],
): number {
  const dex = mod(abilityScore(abilities, "DEX"));
  const worn = wornPieces(gear);
  const shield = worn.shield ? 2 : 0;
  if (worn.armor) {
    const row = equipmentByName.get(worn.armor.toLowerCase());
    const base = row?.ac ? armorClassFromText(row.ac, dex) : null;
    if (base != null) return base + shield + defenseBonus(worn.armor, fightingStyles);
  }
  const unarmored = unarmoredDefenseAc(classId, abilities, gear);
  if (unarmored != null) return unarmored;
  if (classId === "sorcerer" && /draconic/i.test(subclass)) return 10 + dex + mod(abilityScore(abilities, "CHA")) + shield;
  return 10 + dex + shield;
}

/** SRD weapons marked equipped in the bag, in bag order, without repeats. */
export function equippedWeaponNames(gear: unknown): string[] {
  const names: string[] = [];
  for (const entry of Array.isArray(gear) ? gear : []) {
    const row = namedGear(entry);
    if (!row?.equipped) continue;
    const equip = equipmentByName.get(row.name.toLowerCase());
    if (equip?.kind !== "weapon" || !equip.name) continue;
    if (names.some((name) => name.toLowerCase() === equip.name?.toLowerCase())) continue;
    names.push(equip.name);
  }
  return names;
}

/** At the end of creation, worn armor replaces the blank 10. Otherwise Unarmored Defense does. */
export function applyCreationArmorClass(draft: ArmorSheet): void {
  if (!draft.abilities) return;
  const worn = wornPieces(draft.gear);
  if (worn.armor) {
    const row = equipmentByName.get(worn.armor.toLowerCase());
    const base = row?.ac ? armorClassFromText(row.ac, mod(abilityScore(draft.abilities, "DEX"))) : null;
    if (base != null) {
      draft.vitals.ac = base + (worn.shield ? 2 : 0);
      return;
    }
  }
  const next = unarmoredDefenseAc(sheetClassId(draft), draft.abilities, draft.gear);
  if (next != null) draft.vitals.ac = next;
}

/** A just-finished sheet still at level 1, AC 10, and no armor. Later characters keep the AC they saved. */
export function repairCreationDefaultAc(draft: ArmorSheet): void {
  if (Number(draft.vitals?.ac) !== 10) return;
  if (characterLevel(draft) !== 1) return;
  if (!draft.abilities || wornPieces(draft.gear).armor) return;
  const next = unarmoredDefenseAc(sheetClassId(draft), draft.abilities, draft.gear);
  if (next == null || next === 10) return;
  draft.vitals.ac = next;
}

/**
 * Ability edits and ability-score improvements rewrite automatic totals.
 * An overridden skill is left alone. Unarmored AC updates only while it still matches the formula.
 */
export function syncAutomaticTotals(
  draft: ArmorSheet & { abilities: { key: string; score: number }[] },
  previousAbilities?: { key: string; score: number }[],
): void {
  const prof = Number(draft.vitals.prof) || 0;
  noteJackOfAllTrades(draft.abilities, jackOfAllTradesBonus(draft, prof));
  for (const skill of draft.skills || []) {
    if (skill.override !== false) continue;
    skill.val = derivedSkillVal(draft.abilities, prof, skill);
  }
  if (draft.vitals.initOverride === false) draft.vitals.init = derivedInit(draft.abilities);
  const before = previousAbilities ?? draft.abilities;
  const classId = sheetClassId(draft);
  const previousAc = unarmoredDefenseAc(classId, before, draft.gear);
  if (previousAc == null || Number(draft.vitals.ac) !== previousAc) return;
  const nextAc = unarmoredDefenseAc(classId, draft.abilities, draft.gear);
  if (nextAc != null) draft.vitals.ac = nextAc;
}

// A missing `proficient` key was never set (early seeds omitted it). Explicit false is a choice and stays off.
function proficiencyUnset(skill: SkillRow): boolean {
  return skill.proficient == null;
}

function keenSenseSkills(traits: { title?: string; body?: string }[] | undefined): Set<string> {
  const names = new Set<string>();
  for (const trait of traits || []) {
    const text = `${trait.title || ""}\n${trait.body || ""}`;
    if (!/keen senses/i.test(text)) continue;
    for (const skill of SKILL_LIST) {
      const named = new RegExp(`keen senses\\s*\\(\\s*${skill}\\s*\\)`, "i").test(text);
      const granted = new RegExp(`proficiency in ${skill}\\b`, "i").test(text);
      if (named || granted) names.add(skill.toLowerCase());
    }
  }
  return names;
}

function bonusIncludesProficiency(
  skill: SkillRow,
  abilities: { key: string; score: number }[] | undefined,
  proficiency: number,
): boolean {
  if (!abilities?.length || proficiency <= 0) return false;
  if (typeof skill.val !== "string" || !skill.val.trim()) return false;
  const ability = SKILL_ABILITY[skill.name];
  if (!ability) return false;
  const diff = parseModifier(skill.val) - mod(abilityScore(abilities, ability));
  return diff === proficiency || diff === proficiency * 2;
}

/** Sets proficiency only where the sheet already shows it and the flag was never stored. */
function repairUnsetProficiencies(draft: ArmorSheet): void {
  const proficiency = Number(draft.vitals?.prof) || 0;
  const keen = keenSenseSkills(draft.traits);
  for (const skill of draft.skills || []) {
    if (!proficiencyUnset(skill)) continue;
    const fromKeenSenses = keen.has(skill.name.toLowerCase());
    const fromBonus = bonusIncludesProficiency(skill, draft.abilities, proficiency);
    if (!fromKeenSenses && !fromBonus) continue;
    skill.proficient = true;
  }
}

/** Gives a filled sheet the choices object the level guide reads, without replacing picks already saved. */
function repairChoiceStructure(draft: ArmorSheet): void {
  const choices = readChoices(draft.choices);
  const detected = sheetClassId(draft);
  if (!choices.classId && detected) choices.classId = detected;
  draft.choices = choices;
}

/** Placeholder subtitle and a just-finished unarmored AC, plus any standard skills the creator omitted. */
export function repairLoadedSheet<T extends ArmorSheet>(draft: T): T {
  draft.skills = ensureStandardSkills(draft.skills || []);
  if (!sheetNeedsCreation(draft)) {
    repairUnsetProficiencies(draft);
    repairChoiceStructure(draft);
  }
  const speciesName = speciesById(draft.choices?.species || "")?.name || "";
  const className = classById(sheetClassId(draft))?.name || "";
  if (typeof draft.subtitle === "string") draft.subtitle = speciesClassSubtitle(draft.subtitle, speciesName, className);
  repairCreationDefaultAc(draft);
  return draft;
}

const PLACEHOLDER_GEAR = /^(starting item|new item)$/i;
const PLACEHOLDER_ATTACK = /^(new attack)$/i;
const PLACEHOLDER_NAME = /^(character|new character|unnamed)$/i;

/** A blank sheet name, or the "Character" placeholder, is not a name the player chose. */
export function finishedCharacterName(typed: string | null | undefined): string | null {
  const trimmed = (typed ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!trimmed || PLACEHOLDER_NAME.test(trimmed)) return null;
  return trimmed;
}

/** Writes charName when the typed name is finished. A placeholder or blank leaves the sheet unchanged. */
export function acceptCharacterName(draft: { charName: string }, typed: string): boolean {
  const name = finishedCharacterName(typed);
  if (!name) return false;
  draft.charName = name;
  return true;
}

export function sheetNeedsCreation(data: {
  abilities?: { key: string; score: number }[];
  gear?: unknown;
  attacks?: { name?: string }[];
  cantrips?: { name?: string }[];
  prepared?: { name?: string }[];
}): boolean {
  const abilities = data.abilities || [];
  if (abilities.length < ABILITY_ORDER.length) return false;
  if (ABILITY_ORDER.some((key) => abilityScore(abilities, key) !== 10)) return false;
  const gear = Array.isArray(data.gear) ? data.gear : [];
  const gearNames = gear.map((entry) => {
    if (typeof entry === "string") return entry.trim();
    if (entry && typeof entry === "object" && "name" in entry && typeof entry.name === "string") return entry.name.trim();
    return "kept";
  });
  if (gearNames.some((name) => name && !PLACEHOLDER_GEAR.test(name))) return false;
  const attacks = data.attacks || [];
  if (attacks.some((attack) => (attack.name || "").trim() && !PLACEHOLDER_ATTACK.test((attack.name || "").trim()))) return false;
  const spells = [...(data.cantrips || []), ...(data.prepared || [])];
  if (spells.some((spell) => (spell.name || "").trim())) return false;
  return true;
}

export function abilityLabel(key: string): string {
  return ABILITY_LABEL[key as AbilityKey] || key;
}
