import speciesText from "../public/data/srd-species.json";
import { SKILL_LIST, abilityScore, fmtMod, knownSpellRoll, mod } from "./sheet";

export type SpeciesSize = "Small" | "Medium";

export type SpeciesSpell = {
  name: string;
  level: number;
  atLevel: number;
};

export type SpeciesTraitLine = { title: string; body: string };

export type LineageOption = {
  id: string;
  name: string;
  detail: string;
  speed?: number;
  darkvision?: number;
  resistance?: string;
  cantrips: string[];
  /** High elf may keep Prestidigitation or swap it for another Wizard cantrip. */
  cantripChoice?: boolean;
  spells: SpeciesSpell[];
};

export type SpeciesDef = {
  id: string;
  name: string;
  summary: string;
  size: SpeciesSize | "choice";
  speed: number;
  darkvision: number | null;
  skill: { options: string[] } | null;
  lineage: { label: string; options: LineageOption[] } | null;
  spellAbility: boolean;
  feat: boolean;
  extraHp: number;
  traits: SpeciesTraitLine[];
};

export type SpeciesBuild = {
  speciesId: string;
  size?: string;
  lineageId?: string;
  spellAbility?: string;
  skill?: string;
  feat?: string;
  featSkills?: string[];
  lineageCantrip?: string;
};

export type SpeciesSkillGrant = { name: string; source: string };

export type SpeciesSpellGrant = {
  name: string;
  level: number;
  tag: string;
  list: "cantrips" | "prepared";
};

export type SpeciesGrantResult = {
  speciesId: string;
  name: string;
  speed: number;
  size: SpeciesSize | null;
  darkvision: number | null;
  skills: SpeciesSkillGrant[];
  languages: string[];
  traits: { title: string; body: string; source: string }[];
  spells: SpeciesSpellGrant[];
};

export type SpeciesLevelEvent = {
  title: string;
  body: string;
  spells: SpeciesSpellGrant[];
  trait?: { title: string; body: string };
};

const ORIGIN_FEATS = ["Alert", "Magic Initiate", "Savage Attacker", "Skilled"] as const;

type SpeciesText = { id: string; traits: { title: string; body: string }[] };

const SPECIES_TEXT = speciesText as SpeciesText[];

/** SRD wording for a species trait. `chosen` records the pick the book leaves open. */
function officialTrait(speciesId: string, title: string, fallback: string, chosen = ""): string {
  const entry = SPECIES_TEXT.find((row) => row.id === speciesId);
  const trait = entry?.traits.find((row) => row.title.toLowerCase() === title.toLowerCase());
  const body = (trait?.body || fallback).trim();
  return chosen ? `${body}\n\nChosen: ${chosen}.` : body;
}

const CASTING = new Set(["INT", "WIS", "CHA"]);

const SPECIES: SpeciesDef[] = [
  {
    id: "dragonborn",
    name: "Dragonborn",
    summary: "Choose a dragon. Breath weapon, a matching resistance, and darkvision. No skill.",
    size: "Medium",
    speed: 30,
    darkvision: 60,
    skill: null,
    spellAbility: false,
    feat: false,
    extraHp: 0,
    lineage: {
      label: "Ancestry",
      options: [
        dragon("black", "Black", "Acid"),
        dragon("blue", "Blue", "Lightning"),
        dragon("brass", "Brass", "Fire"),
        dragon("bronze", "Bronze", "Lightning"),
        dragon("copper", "Copper", "Acid"),
        dragon("gold", "Gold", "Fire"),
        dragon("green", "Green", "Poison"),
        dragon("red", "Red", "Fire"),
        dragon("silver", "Silver", "Cold"),
        dragon("white", "White", "Cold"),
      ],
    },
    traits: [
      {
        title: "Breath Weapon",
        body: "Replace one attack with a 15-foot cone or a 30-foot line. Dexterity save, DC 8 + Constitution modifier + proficiency. Damage starts at 1d10 and rises by 1d10 at levels 5, 11, and 17. Uses equal your proficiency bonus, regained on a Long Rest.",
      },
      {
        title: "Draconic Flight",
        body: "At level 5, a Bonus Action grants spectral wings for 10 minutes and a Fly Speed equal to your Speed. Once per Long Rest.",
      },
    ],
  },
  {
    id: "dwarf",
    name: "Dwarf",
    summary: "Darkvision, poison resilience, extra hit points, and stonecunning. No skill.",
    size: "Medium",
    speed: 30,
    darkvision: 120,
    skill: null,
    lineage: null,
    spellAbility: false,
    feat: false,
    extraHp: 1,
    traits: [
      { title: "Dwarven Resilience", body: "Resistance to Poison damage, and Advantage on saves against the Poisoned condition." },
      { title: "Dwarven Toughness", body: "Hit point maximum increases by 1 now and by 1 at each level." },
      { title: "Stonecunning", body: "Bonus Action: Tremorsense 60 feet for 10 minutes while touching stone. Uses equal your proficiency bonus, regained on a Long Rest." },
    ],
  },
  {
    id: "elf",
    name: "Elf",
    summary: "Choose a lineage and one of Insight, Perception, or Survival.",
    size: "Medium",
    speed: 30,
    darkvision: 60,
    skill: { options: ["Insight", "Perception", "Survival"] },
    spellAbility: true,
    feat: false,
    extraHp: 0,
    lineage: {
      label: "Lineage",
      options: [
        {
          id: "drow",
          name: "Drow",
          detail: "Darkvision 120 feet. Dancing Lights. Faerie Fire at level 3. Darkness at level 5.",
          darkvision: 120,
          cantrips: ["Dancing Lights"],
          spells: [
            { name: "Faerie Fire", level: 1, atLevel: 3 },
            { name: "Darkness", level: 2, atLevel: 5 },
          ],
        },
        {
          id: "high-elf",
          name: "High Elf",
          detail: "Prestidigitation, or another Wizard cantrip after a Long Rest. Detect Magic at level 3. Misty Step at level 5.",
          cantrips: [],
          cantripChoice: true,
          spells: [
            { name: "Detect Magic", level: 1, atLevel: 3 },
            { name: "Misty Step", level: 2, atLevel: 5 },
          ],
        },
        {
          id: "wood-elf",
          name: "Wood Elf",
          detail: "Speed 35 feet. Druidcraft. Longstrider at level 3. Pass without Trace at level 5.",
          speed: 35,
          cantrips: ["Druidcraft"],
          spells: [
            { name: "Longstrider", level: 1, atLevel: 3 },
            { name: "Pass without Trace", level: 2, atLevel: 5 },
          ],
        },
      ],
    },
    traits: [
      { title: "Fey Ancestry", body: "Advantage on saves against the Charmed condition." },
      { title: "Trance", body: "You finish a Long Rest in 4 hours of trance, and magic cannot put you to sleep." },
    ],
  },
  {
    id: "gnome",
    name: "Gnome",
    summary: "Choose a lineage. Darkvision and cunning. No skill.",
    size: "Small",
    speed: 30,
    darkvision: 60,
    skill: null,
    spellAbility: true,
    feat: false,
    extraHp: 0,
    lineage: {
      label: "Lineage",
      options: [
        {
          id: "forest-gnome",
          name: "Forest Gnome",
          detail: "Minor Illusion, and Speak with Animals always prepared.",
          cantrips: ["Minor Illusion"],
          spells: [{ name: "Speak with Animals", level: 1, atLevel: 1 }],
        },
        {
          id: "rock-gnome",
          name: "Rock Gnome",
          detail: "Mending and Prestidigitation. You can make a tiny clockwork device.",
          cantrips: ["Mending", "Prestidigitation"],
          spells: [],
        },
      ],
    },
    traits: [
      { title: "Gnomish Cunning", body: "Advantage on Intelligence, Wisdom, and Charisma saving throws." },
    ],
  },
  {
    id: "goliath",
    name: "Goliath",
    summary: "Choose a giant ancestry. Speed 35. No darkvision and no skill.",
    size: "Medium",
    speed: 35,
    darkvision: null,
    skill: null,
    spellAbility: false,
    feat: false,
    extraHp: 0,
    lineage: {
      label: "Ancestry",
      options: [
        { id: "cloud", name: "Cloud's Jaunt", detail: "Bonus Action: teleport up to 30 feet to a space you can see.", cantrips: [], spells: [] },
        { id: "fire", name: "Fire's Burn", detail: "When you hit and deal damage, add 1d10 Fire damage.", cantrips: [], spells: [] },
        { id: "frost", name: "Frost's Chill", detail: "When you hit and deal damage, add 1d6 Cold and reduce Speed by 10 feet.", cantrips: [], spells: [] },
        { id: "hill", name: "Hill's Tumble", detail: "When you hit a Large or smaller creature and deal damage, it falls Prone.", cantrips: [], spells: [] },
        { id: "stone", name: "Stone's Endurance", detail: "Reaction when you take damage: reduce it by 1d12 + Constitution modifier.", cantrips: [], spells: [] },
        { id: "storm", name: "Storm's Thunder", detail: "Reaction when a creature within 60 feet damages you: deal 1d8 Thunder damage.", cantrips: [], spells: [] },
      ],
    },
    traits: [
      { title: "Large Form", body: "At level 5, become Large for 10 minutes. Advantage on Strength checks and Speed +10. Once per Long Rest." },
      { title: "Powerful Build", body: "Advantage on checks to end the Grappled condition. You count as one size larger for carrying capacity." },
    ],
  },
  {
    id: "halfling",
    name: "Halfling",
    summary: "Brave, nimble, lucky, and naturally stealthy. No skill.",
    size: "Small",
    speed: 30,
    darkvision: null,
    skill: null,
    lineage: null,
    spellAbility: false,
    feat: false,
    extraHp: 0,
    traits: [
      { title: "Brave", body: "Advantage on saves against the Frightened condition." },
      { title: "Halfling Nimbleness", body: "You can move through a larger creature's space, but you cannot stop there." },
      { title: "Luck", body: "When you roll a 1 on a d20 test, reroll it and use the new roll." },
      { title: "Naturally Stealthy", body: "You can Hide when you are obscured only by a creature at least one size larger than you." },
    ],
  },
  {
    id: "human",
    name: "Human",
    summary: "Choose a size, one skill, and an origin feat.",
    size: "choice",
    speed: 30,
    darkvision: null,
    skill: { options: [] },
    lineage: null,
    spellAbility: false,
    feat: true,
    extraHp: 0,
    traits: [
      { title: "Resourceful", body: "You gain Heroic Inspiration whenever you finish a Long Rest." },
    ],
  },
  {
    id: "orc",
    name: "Orc",
    summary: "Adrenaline Rush, darkvision, and Relentless Endurance. No skill.",
    size: "Medium",
    speed: 30,
    darkvision: 120,
    skill: null,
    lineage: null,
    spellAbility: false,
    feat: false,
    extraHp: 0,
    traits: [
      { title: "Adrenaline Rush", body: "Dash as a Bonus Action and gain temporary hit points equal to your proficiency bonus. Uses equal your proficiency bonus, regained on a Short or Long Rest." },
      { title: "Relentless Endurance", body: "When you drop to 0 hit points, you can drop to 1 instead. Once per Long Rest." },
    ],
  },
  {
    id: "tiefling",
    name: "Tiefling",
    summary: "Choose a size and a fiendish legacy. Darkvision and Thaumaturgy.",
    size: "choice",
    speed: 30,
    darkvision: 60,
    skill: null,
    spellAbility: true,
    feat: false,
    extraHp: 0,
    lineage: {
      label: "Legacy",
      options: [
        {
          id: "abyssal",
          name: "Abyssal",
          detail: "Poison resistance and Poison Spray. Ray of Sickness at level 3. Hold Person at level 5.",
          resistance: "Poison",
          cantrips: ["Poison Spray"],
          spells: [
            { name: "Ray of Sickness", level: 1, atLevel: 3 },
            { name: "Hold Person", level: 2, atLevel: 5 },
          ],
        },
        {
          id: "chthonic",
          name: "Chthonic",
          detail: "Necrotic resistance and Chill Touch. False Life at level 3. Ray of Enfeeblement at level 5.",
          resistance: "Necrotic",
          cantrips: ["Chill Touch"],
          spells: [
            { name: "False Life", level: 1, atLevel: 3 },
            { name: "Ray of Enfeeblement", level: 2, atLevel: 5 },
          ],
        },
        {
          id: "infernal",
          name: "Infernal",
          detail: "Fire resistance and Fire Bolt. Hellish Rebuke at level 3. Darkness at level 5.",
          resistance: "Fire",
          cantrips: ["Fire Bolt"],
          spells: [
            { name: "Hellish Rebuke", level: 1, atLevel: 3 },
            { name: "Darkness", level: 2, atLevel: 5 },
          ],
        },
      ],
    },
    traits: [
      { title: "Otherworldly Presence", body: "You know Thaumaturgy. It uses the same spellcasting ability as your legacy." },
    ],
  },
];

function dragon(id: string, name: string, damage: string): LineageOption {
  return {
    id,
    name,
    detail: `${damage} breath weapon and resistance.`,
    resistance: damage,
    cantrips: [],
    spells: [],
  };
}

export function originFeatNames(): string[] {
  return [...ORIGIN_FEATS];
}

export function speciesCatalog(): SpeciesDef[] {
  return SPECIES;
}

export function speciesById(id: string): SpeciesDef | undefined {
  const key = id.trim().toLowerCase();
  return SPECIES.find((species) => species.id === key);
}

export function lineageOption(species: SpeciesDef, lineageId: string): LineageOption | undefined {
  const key = lineageId.trim().toLowerCase();
  return species.lineage?.options.find((option) => option.id === key);
}

export function lineageLabel(speciesId: string, lineageId: string): string {
  const species = speciesById(speciesId);
  if (!species) return "";
  return lineageOption(species, lineageId)?.name || "";
}

function knownSkill(name: string | undefined, options: string[]): string {
  const trimmed = (name || "").trim();
  if (!trimmed) return "";
  const pool = options.length > 0 ? options : SKILL_LIST;
  return pool.find((skill) => skill.toLowerCase() === trimmed.toLowerCase()) || "";
}

function knownFeat(name: string | undefined): string {
  const trimmed = (name || "").trim();
  return ORIGIN_FEATS.find((feat) => feat.toLowerCase() === trimmed.toLowerCase()) || "";
}

function knownSize(species: SpeciesDef, size: string | undefined): SpeciesSize | null {
  if (species.size === "Small" || species.size === "Medium") return species.size;
  if (size === "Small" || size === "Medium") return size;
  return null;
}

function castingAbility(value: string | undefined): string {
  const key = (value || "").trim().toUpperCase();
  return CASTING.has(key) ? key : "";
}

export function speciesGrantBlockers(build: SpeciesBuild): string[] {
  const species = speciesById(build.speciesId);
  if (!species) return ["Choose a species."];
  const missing: string[] = [];
  if (species.size === "choice" && !knownSize(species, build.size)) missing.push("Choose Small or Medium.");
  if (species.lineage && !lineageOption(species, build.lineageId || "")) missing.push(`Choose a ${species.lineage.label.toLowerCase()}.`);
  if (species.spellAbility && !castingAbility(build.spellAbility)) missing.push("Choose Intelligence, Wisdom, or Charisma for species spells.");
  if (species.skill && !knownSkill(build.skill, species.skill.options)) missing.push("Choose the species skill.");
  if (species.feat && !knownFeat(build.feat)) missing.push("Choose an origin feat.");
  if (knownFeat(build.feat) === "Skilled") {
    const skills = (build.featSkills || []).map((name) => knownSkill(name, [])).filter(Boolean);
    if (new Set(skills.map((name) => name.toLowerCase())).size < 3) missing.push("Skilled grants three skills or tools. Choose three skills.");
  }
  const lineage = species.lineage ? lineageOption(species, build.lineageId || "") : undefined;
  if (lineage?.cantripChoice && !knownSkill(build.lineageCantrip, wizardCantripNames())) missing.push("Choose the lineage cantrip.");
  return missing;
}

let wizardCantrips: string[] | null = null;

export function wizardCantripNames(): string[] {
  if (wizardCantrips) return wizardCantrips;
  wizardCantrips = [
    "Acid Splash",
    "Chill Touch",
    "Dancing Lights",
    "Elementalism",
    "Fire Bolt",
    "Light",
    "Mage Hand",
    "Mending",
    "Message",
    "Minor Illusion",
    "Poison Spray",
    "Prestidigitation",
    "Ray of Frost",
    "Shocking Grasp",
    "True Strike",
  ];
  return wizardCantrips;
}

function spellTag(title: string): string {
  return `Species · ${title}`;
}

function abilityLabel(key: string): string {
  if (key === "INT") return "Intelligence";
  if (key === "WIS") return "Wisdom";
  if (key === "CHA") return "Charisma";
  return key;
}

export function resolveSpeciesGrants(build: SpeciesBuild): SpeciesGrantResult | null {
  const species = speciesById(build.speciesId);
  if (!species) return null;
  const lineage = species.lineage ? lineageOption(species, build.lineageId || "") : undefined;
  const size = knownSize(species, build.size);
  const speed = lineage?.speed || species.speed;
  const darkvision = lineage?.darkvision ?? species.darkvision;
  const source = `species:${species.id}`;
  const skills: SpeciesSkillGrant[] = [];
  const skill = species.skill ? knownSkill(build.skill, species.skill.options) : "";
  if (skill) skills.push({ name: skill, source });
  const feat = species.feat ? knownFeat(build.feat) : "";
  if (feat === "Skilled") {
    const seen = new Set(skills.map((row) => row.name.toLowerCase()));
    for (const name of build.featSkills || []) {
      const known = knownSkill(name, []);
      if (!known || seen.has(known.toLowerCase())) continue;
      seen.add(known.toLowerCase());
      skills.push({ name: known, source: `${source}:skilled` });
      if (skills.filter((row) => row.source.endsWith(":skilled")).length >= 3) break;
    }
  }
  const traits: SpeciesGrantResult["traits"] = [];
  if (size) traits.push({ title: species.name, body: `${size} Humanoid. Speed ${speed} feet.`, source });
  if (darkvision) {
    const written = officialTrait(species.id, "Darkvision", `You have Darkvision with a range of ${darkvision} feet.`);
    traits.push({
      title: "Darkvision",
      body: written.replace(/range of \d+ feet/i, `range of ${darkvision} feet`),
      source,
    });
  }
  if (lineage?.resistance && species.id === "dragonborn") {
    traits.push({
      title: "Draconic Ancestry",
      body: officialTrait(species.id, "Draconic Ancestry", `${lineage.name} dragon.`, `${lineage.name} dragon, ${lineage.resistance}`),
      source,
    });
    traits.push({
      title: "Damage Resistance",
      body: officialTrait(species.id, "Damage Resistance", `Resistance to ${lineage.resistance} damage.`, lineage.resistance),
      source,
    });
  }
  if (lineage && species.id === "goliath") {
    traits.push({
      title: "Giant Ancestry",
      body: officialTrait(species.id, "Giant Ancestry", lineage.detail, lineage.name),
      source,
    });
  }
  if (skill && species.id === "elf") traits.push({ title: "Keen Senses", body: officialTrait(species.id, "Keen Senses", `Proficiency in ${skill}.`, skill), source });
  if (skill && species.id === "human") traits.push({ title: "Skillful", body: officialTrait(species.id, "Skillful", `Proficiency in ${skill}.`, skill), source });
  if (feat) {
    const skilled = skills.filter((row) => row.source.endsWith(":skilled")).map((row) => row.name).join(", ");
    traits.push({
      title: "Versatile",
      body: officialTrait(species.id, "Versatile", `Origin feat: ${feat}.`, skilled ? `${feat} (${skilled})` : feat),
      source,
    });
  }
  for (const trait of species.traits) {
    if (species.id === "tiefling" && trait.title === "Otherworldly Presence" && !lineage) continue;
    traits.push({ title: trait.title, body: officialTrait(species.id, trait.title, trait.body), source });
  }
  const casting = castingAbility(build.spellAbility);
  const spells: SpeciesSpellGrant[] = [];
  if (lineage && species.id === "elf") {
    const cantrip = lineage.cantripChoice ? knownSkill(build.lineageCantrip, wizardCantripNames()) : lineage.cantrips[0] || "";
    const later = lineage.spells.map((spell) => `${spell.name} at level ${spell.atLevel}`).join(". ");
    traits.push({
      title: "Elven Lineage",
      body: officialTrait(
        species.id,
        "Elven Lineage",
        `${lineage.name}. ${cantrip ? `${cantrip}. ` : ""}${later}.`,
        `${lineage.name}${cantrip ? `, ${cantrip}` : ""}. Spellcasting ability ${abilityLabel(casting) || "not chosen"}`,
      ),
      source,
    });
    if (cantrip) spells.push({ name: cantrip, level: 0, tag: spellTag("Elven Lineage"), list: "cantrips" });
  }
  if (lineage && species.id === "gnome") {
    traits.push({
      title: "Gnomish Lineage",
      body: officialTrait(species.id, "Gnomish Lineage", lineage.detail, `${lineage.name}. Spellcasting ability ${abilityLabel(casting) || "not chosen"}`),
      source,
    });
    for (const name of lineage.cantrips) spells.push({ name, level: 0, tag: spellTag("Gnomish Lineage"), list: "cantrips" });
    for (const spell of lineage.spells) {
      if (spell.atLevel === 1) spells.push({ name: spell.name, level: spell.level, tag: spellTag("Gnomish Lineage"), list: "prepared" });
    }
  }
  if (lineage && species.id === "tiefling") {
    traits.push({
      title: "Fiendish Legacy",
      body: officialTrait(
        species.id,
        "Fiendish Legacy",
        lineage.detail,
        `${lineage.name}. Resistance to ${lineage.resistance} damage. Spellcasting ability ${abilityLabel(casting) || "not chosen"}`,
      ),
      source,
    });
    for (const name of lineage.cantrips) spells.push({ name, level: 0, tag: spellTag("Fiendish Legacy"), list: "cantrips" });
    spells.push({ name: "Thaumaturgy", level: 0, tag: spellTag("Otherworldly Presence"), list: "cantrips" });
  }
  return {
    speciesId: species.id,
    name: species.name,
    speed,
    size,
    darkvision,
    skills,
    languages: [],
    traits,
    spells,
  };
}

export function speciesLevelEvent(speciesId: string, lineageId: string, level: number): SpeciesLevelEvent | null {
  const species = speciesById(speciesId);
  if (!species || level < 1) return null;
  const lineage = species.lineage ? lineageOption(species, lineageId) : undefined;
  if (species.lineage && (level === 3 || level === 5)) {
    if (!lineage) {
      return {
        title: species.name,
        body: `${species.name} is known, and the ${species.lineage.label.toLowerCase()} is not saved. No lineage spell was added.`,
        spells: [],
      };
    }
    const gained = lineage.spells.filter((spell) => spell.atLevel === level);
    if (gained.length) {
      const tagTitle = species.id === "tiefling" ? "Fiendish Legacy" : species.id === "gnome" ? "Gnomish Lineage" : "Elven Lineage";
      return {
        title: tagTitle,
        body: `${gained.map((spell) => spell.name).join(", ")} from ${lineage.name}. Once without a spell slot on a Long Rest. This does not use a class spell pick.`,
        spells: gained.map((spell) => ({
          name: spell.name,
          level: spell.level,
          tag: spellTag(tagTitle),
          list: spell.level <= 0 ? "cantrips" as const : "prepared" as const,
        })),
      };
    }
  }
  if (species.id === "dragonborn" && level === 5) {
    const body = officialTrait(species.id, "Draconic Flight", "At level 5 you can grant yourself a Fly Speed equal to your Speed.");
    return { title: "Draconic Flight", body, spells: [], trait: { title: "Draconic Flight", body } };
  }
  if (species.id === "goliath" && level === 5) {
    const body = officialTrait(species.id, "Large Form", "At level 5 you can become Large.");
    return { title: "Large Form", body, spells: [], trait: { title: "Large Form", body } };
  }
  return null;
}

/** Drops lineage spells granted at this level. A class spell with the same name and a different tag stays. */
export function dropLineageSpells<T extends { name?: string; tag?: string }>(
  cards: T[],
  spells: { name: string; tag: string }[],
): T[] {
  if (!spells.length) return cards;
  return cards.filter((card) => {
    const name = (card.name || "").trim().toLowerCase();
    const tag = (card.tag || "").trim().toLowerCase();
    return !spells.some((spell) => spell.name.toLowerCase() === name && spell.tag.toLowerCase() === tag);
  });
}

export function speciesExtraHp(speciesId: string): number {
  return speciesById(speciesId)?.extraHp || 0;
}

export function detectSheetSpecies(data: { subtitle?: string; choices?: { species?: string } }): SpeciesDef | undefined {
  const saved = speciesById(data.choices?.species || "");
  if (saved) return saved;
  const subtitle = (data.subtitle || "").replace(/<[^>]*>/g, " ").replace(/&middot;|&#183;|&nbsp;/gi, " ");
  const hits = SPECIES.filter((species) => new RegExp(`\\b${species.name}\\b`, "i").test(subtitle));
  return hits.length === 1 ? hits[0] : undefined;
}

const SUBTITLE_PLACEHOLDERS = new Set(["Species", "Class", "Background"]);

/** Fills the template subtitle. The untouched "Background" token is not a chosen background. */
export function speciesClassSubtitle(current: string, speciesName: string, className: string): string {
  const raw = current || "";
  const parts = raw
    .replace(/&middot;|&#183;|&nbsp;/gi, "·")
    .split("·")
    .map((part) => part.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0);
  if (!parts.some((part) => SUBTITLE_PLACEHOLDERS.has(part))) return raw;
  const filled = parts
    .filter((part) => part !== "Background")
    .map((part) => {
      if (part === "Species") return speciesName || "Species";
      if (part === "Class") return className || "Class";
      return part;
    });
  if (speciesName && className) {
    const onlyIdentity = filled.every((part) => part === speciesName || part === className || part === `${speciesName} ${className}`);
    if (onlyIdentity) return `${speciesName} ${className}`;
  }
  return filled.join(" &middot; ");
}

export function nextCreationStep(build: SpeciesBuild, classId: string, granted: boolean, backgroundId = ""): string {
  if (speciesGrantBlockers(build).length) {
    const species = speciesById(build.speciesId);
    if (!species) return "species";
    if (species.size === "choice" && !knownSize(species, build.size)) return "size";
    if (species.lineage && !lineageOption(species, build.lineageId || "")) return "lineage";
    if (species.spellAbility && !castingAbility(build.spellAbility)) return "casting";
    if (species.skill && !knownSkill(build.skill, species.skill.options)) return "speciesSkill";
    if (species.feat && !knownFeat(build.feat)) return "feat";
    if (knownFeat(build.feat) === "Skilled") return "featSkills";
    return "cantrip";
  }
  if (!backgroundId) return "background";
  if (!classId) return "class";
  if (!granted) return "scores";
  return "skills";
}

type SpeciesSheet = {
  subtitle?: string;
  vitals: { speed: number; prof?: number };
  abilities?: { key: string; score: number }[];
  skills: { name: string; val?: string; proficient?: boolean; expertise?: boolean; override?: boolean; source?: string }[];
  languages?: string[];
  traits: { title: string; body: string; source?: string }[];
  cantrips?: { name?: string; tag?: string; info?: string; bonus?: string; damage?: string; level?: number; free?: number; freeUsed?: number }[];
  prepared?: { name?: string; tag?: string; info?: string; bonus?: string; damage?: string; level?: number; free?: number; freeUsed?: number }[];
  choices?: {
    species?: string;
    speciesLineage?: string;
    speciesSize?: string;
    speciesSpellAbility?: string;
    speciesFeat?: string;
    speciesCantrip?: string;
    speciesSkills?: string[];
    speciesFeatSkills?: string[];
    speciesGranted?: boolean;
    [key: string]: unknown;
  };
};

function speciesSpellCard(
  spell: SpeciesSpellGrant,
  abilities: { key: string; score: number }[],
  proficiency: number,
  ability: string,
) {
  const roll = knownSpellRoll(spell.name);
  const bonus = roll?.attack && ability ? fmtMod(proficiency + mod(abilityScore(abilities, ability))) : "";
  return {
    name: spell.name,
    tag: spell.tag,
    info: "",
    bonus,
    damage: roll?.damage || "",
    level: spell.level,
    free: 0,
    freeUsed: 0,
  };
}

export function applySpeciesGrants(draft: SpeciesSheet, build: SpeciesBuild, className = ""): SpeciesGrantResult | null {
  const result = resolveSpeciesGrants(build);
  if (!result) return null;
  const choices = draft.choices && typeof draft.choices === "object" ? draft.choices : {};
  const speciesSkill = result.skills.find((skill) => skill.source === `species:${result.speciesId}`);
  const featSkills = result.skills.filter((skill) => skill.source.endsWith(":skilled")).map((skill) => skill.name);
  choices.species = result.speciesId;
  choices.speciesLineage = (build.lineageId || "").trim().toLowerCase();
  choices.speciesSize = result.size || "";
  choices.speciesSpellAbility = castingAbility(build.spellAbility);
  choices.speciesFeat = knownFeat(build.feat);
  choices.speciesCantrip = result.spells.find((spell) => spell.tag.includes("Elven Lineage") && spell.level === 0)?.name || "";
  choices.speciesSkills = speciesSkill ? [speciesSkill.name] : [];
  choices.speciesFeatSkills = featSkills;
  choices.speciesGranted = true;
  draft.choices = choices;
  draft.vitals.speed = result.speed;
  draft.subtitle = speciesClassSubtitle(draft.subtitle || "", result.name, className);
  draft.skills = (draft.skills || []).filter((skill) => {
    if ((skill.source || "").startsWith("species:")) return false;
    if (result.skills.length && /^(skill|new skill)$/i.test(skill.name.trim())) return false;
    return true;
  });
  for (const grant of result.skills) {
    const existing = draft.skills.find((skill) => skill.name.toLowerCase() === grant.name.toLowerCase());
    if (existing) {
      existing.proficient = true;
      existing.override = false;
      existing.source = grant.source;
      continue;
    }
    draft.skills.push({ name: grant.name, val: "+0", proficient: true, override: false, source: grant.source });
  }
  draft.traits = (draft.traits || []).filter((trait) => {
    if ((trait.source || "").startsWith("species:")) return false;
    if (result.traits.length && /^new trait$/i.test(trait.title.trim())) return false;
    return true;
  });
  for (const trait of result.traits) {
    if (draft.traits.some((row) => row.title.toLowerCase() === trait.title.toLowerCase())) continue;
    draft.traits.push(trait);
  }
  const ability = castingAbility(build.spellAbility);
  const proficiency = Number(draft.vitals.prof);
  const prof = Number.isFinite(proficiency) ? proficiency : 2;
  const abilities = draft.abilities || [];
  draft.cantrips = (draft.cantrips || []).filter((spell) => !(spell.tag || "").startsWith("Species"));
  draft.prepared = (draft.prepared || []).filter((spell) => !(spell.tag || "").startsWith("Species"));
  for (const spell of result.spells) {
    const list = spell.list === "cantrips" ? draft.cantrips : draft.prepared;
    if (!list) continue;
    if (list.some((card) => (card.name || "").toLowerCase() === spell.name.toLowerCase())) continue;
    list.push(speciesSpellCard(spell, abilities, prof, ability));
  }
  return result;
}
