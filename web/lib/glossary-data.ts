import glossaryJson from "../public/data/srd-glossary.json";

export type GlossaryEntry = {
  term: string;
  cat: string;
  desc: string;
  summary?: string;
};

const PLAYER_AID: GlossaryEntry[] = [
  { term: "Strength", cat: "Ability", desc: "Physical power — melee attacks, carrying capacity, and Athletics checks." },
  { term: "Dexterity", cat: "Ability", desc: "Agility and reflexes — AC, initiative, ranged attacks, and Acrobatics/Stealth/Sleight of Hand." },
  { term: "Constitution", cat: "Ability", desc: "Health and stamina — hit points and Concentration saves." },
  { term: "Intelligence", cat: "Ability", desc: "Reasoning and memory — Arcana/History/Investigation/Nature/Religion, and wizard spellcasting." },
  { term: "Wisdom", cat: "Ability", desc: "Perception and insight — Animal Handling/Insight/Medicine/Perception/Survival, and cleric/druid spellcasting." },
  { term: "Charisma", cat: "Ability", desc: "Force of personality — Deception/Intimidation/Performance/Persuasion, and bard/sorcerer/warlock spellcasting." },
  { term: "Acrobatics", cat: "Skill (Dex)", desc: "Staying on your feet in tricky situations — tumbling, balancing, escaping a grapple." },
  { term: "Animal Handling", cat: "Skill (Wis)", desc: "Calming, controlling, or reading the intentions of an animal." },
  { term: "Arcana", cat: "Skill (Int)", desc: "Recalling lore about spells, magic items, planes, and magical traditions." },
  { term: "Athletics", cat: "Skill (Str)", desc: "Climbing, jumping, swimming, and grappling." },
  { term: "Deception", cat: "Skill (Cha)", desc: "Convincingly hiding the truth, verbally or through disguise." },
  { term: "History", cat: "Skill (Int)", desc: "Recalling lore about historical events, people, and civilizations." },
  { term: "Insight", cat: "Skill (Wis)", desc: "Reading true intentions — spotting a lie, a bluff, or hidden motive." },
  { term: "Intimidation", cat: "Skill (Cha)", desc: "Influencing someone through threats, hostile actions, or physical presence." },
  { term: "Investigation", cat: "Skill (Int)", desc: "Deducing details from clues — finding a hidden object, spotting how a trap works." },
  { term: "Medicine", cat: "Skill (Wis)", desc: "Diagnosing illness, stabilizing the dying, identifying cause of death." },
  { term: "Nature", cat: "Skill (Int)", desc: "Recalling lore about terrain, plants, animals, and weather." },
  { term: "Perception", cat: "Skill (Wis)", desc: "Spotting, hearing, or otherwise noticing something." },
  { term: "Performance", cat: "Skill (Cha)", desc: "Delighting an audience with music, dance, acting, or storytelling." },
  { term: "Persuasion", cat: "Skill (Cha)", desc: "Influencing someone with tact, social graces, or good arguments." },
  { term: "Religion", cat: "Skill (Int)", desc: "Recalling lore about deities, rites, prayers, and religious hierarchies." },
  { term: "Sleight of Hand", cat: "Skill (Dex)", desc: "Manual trickery — palming an object, picking a pocket, planting something unnoticed." },
  { term: "Stealth", cat: "Skill (Dex)", desc: "Concealing yourself from enemies, slipping past guards, sneaking up on someone." },
  { term: "Survival", cat: "Skill (Wis)", desc: "Tracking, foraging, navigating the wilds, predicting weather." },
];

const CONCENTRATING: GlossaryEntry = {
  term: "Concentrating",
  cat: "Condition",
  summary: "A spell you are holding that requires concentration.",
  desc: "A spell you are holding that requires concentration. The Rules Glossary entry is Concentration.",
};

const srd = glossaryJson as GlossaryEntry[];

export const GLOSSARY: GlossaryEntry[] = [
  ...PLAYER_AID,
  ...srd.filter((entry) => entry.cat === "Condition"),
  CONCENTRATING,
  ...srd.filter((entry) => entry.cat !== "Condition"),
];
