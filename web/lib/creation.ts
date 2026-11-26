import equipmentData from "../public/data/srd-equipment.json";
import {
  ABILITY_LABEL,
  featuresForLevel,
  levelRow,
  type AbilityKey,
  type ClassDef,
  type ClassFeature,
} from "./classes";
import { gearCatalogFromEquipment, gearItemFromName, type GearItem } from "./gear";
import { SKILL_LIST, abilityScore, fmtMod, mod } from "./sheet";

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
  damage?: string;
  properties?: string;
  range?: string;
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

/** Class skill picks stay at the class count. A species skill is already granted, so it is not one of those picks. */
export function classSkillOffer(profile: CreationProfile, granted: string[]): { count: number; options: string[]; grantedOnList: string[] } {
  const taken = new Set(granted.map((name) => name.toLowerCase()));
  const base = profile.skills.length > 0 ? profile.skills : SKILL_LIST;
  const grantedOnList = granted.filter((name) => base.some((option) => option.toLowerCase() === name.toLowerCase()));
  return {
    count: profile.skillCount,
    options: base.filter((name) => !taken.has(name.toLowerCase())),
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

export function applySkillProficiencies<T extends { name: string; val?: string; proficient?: boolean; expertise?: boolean; override?: boolean }>(
  skills: T[],
  names: string[],
): T[] {
  const chosen = new Set(names.map((name) => name.toLowerCase()));
  const kept = skills.filter((skill) => {
    const name = skill.name.trim();
    if (!name || PLACEHOLDER_SKILL.test(name)) return false;
    return !chosen.has(name.toLowerCase());
  });
  const marked = names.map((name) => {
    const existing = skills.find((skill) => skill.name.toLowerCase() === name.toLowerCase());
    return {
      ...(existing || { name, val: "+0" }),
      name,
      val: existing?.val || "+0",
      proficient: true,
      override: false as const,
    };
  });
  return [...marked, ...kept] as T[];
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

export function weaponAttackAbility(name: string, abilities: { key: string; score: number }[]): AbilityKey {
  const row = equipmentByName.get(name.trim().toLowerCase());
  const properties = row?.properties || "";
  const finesse = /finesse/i.test(properties);
  const ranged = row?.range === "Ranged";
  const strength = abilityScore(abilities, "STR");
  const dexterity = abilityScore(abilities, "DEX");
  if (finesse) return dexterity > strength ? "DEX" : strength > dexterity ? "STR" : "DEX";
  if (ranged) return "DEX";
  return "STR";
}

export function attackForWeapon(
  name: string,
  abilities: { key: string; score: number }[],
  proficiency: number,
): CreationAttack | null {
  const row = equipmentByName.get(name.trim().toLowerCase());
  if (!row || row.kind !== "weapon") return null;
  const ability = weaponAttackAbility(name, abilities);
  const modifier = mod(abilityScore(abilities, ability));
  const dice = damageDice(row.damage || "");
  const damage = modifier === 0 || !dice ? dice : `${dice}${fmtMod(modifier)}`;
  return {
    name: row.name || name,
    bonus: fmtMod(proficiency + modifier),
    damage,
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
