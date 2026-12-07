import backgroundsJson from "../public/data/srd-backgrounds.json";
import { featChoices, type AbilityKey, type CharacterChoices } from "./classes";
import type { StartingItem, StartingOption } from "./creation";

export type BackgroundPackage = {
  id: "A" | "B";
  label: string;
  gold: number;
  items: StartingItem[];
};

export type BackgroundDef = {
  id: string;
  name: string;
  abilities: AbilityKey[];
  feat: string;
  spellList: string;
  skills: string[];
  tool: string;
  toolChoice: string;
  optionA: BackgroundPackage;
  optionB: BackgroundPackage;
};

const ABILITIES = new Set<AbilityKey>(["STR", "DEX", "CON", "INT", "WIS", "CHA"]);

export const GAMING_SETS = ["Dice", "Dragonchess", "Playing Cards", "Three-Dragon Ante"] as const;

const BACKGROUNDS = backgroundsJson as BackgroundDef[];

export function backgroundCatalog(): BackgroundDef[] {
  return BACKGROUNDS;
}

export function backgroundById(id: string): BackgroundDef | undefined {
  const key = id.trim().toLowerCase();
  return BACKGROUNDS.find((entry) => entry.id === key);
}

export function backgroundToolName(background: BackgroundDef, chosen: string): string {
  if (background.tool) return background.tool;
  const match = GAMING_SETS.find((name) => name.toLowerCase() === chosen.trim().toLowerCase());
  return match || "";
}

export function backgroundFeatText(background: BackgroundDef): string {
  const feat = featChoices("asi").find((entry) => entry.name.toLowerCase() === background.feat.toLowerCase());
  const list = background.spellList ? `Spell list: ${background.spellList}.` : "";
  return [list, feat?.detail || background.feat].filter(Boolean).join("\n\n");
}

export type ScoreBump = { mode: "" | "split" | "even"; plusTwo: string; plusOne: string };

export function scoreBumpBlockers(background: BackgroundDef, bump: ScoreBump): string[] {
  const allowed = new Set(background.abilities);
  if (bump.mode === "even") return [];
  if (bump.mode !== "split") return ["Choose +2 and +1, or +1 to each listed ability."];
  const plusTwo = bump.plusTwo.trim().toUpperCase();
  const plusOne = bump.plusOne.trim().toUpperCase();
  if (!ABILITIES.has(plusTwo as AbilityKey) || !allowed.has(plusTwo as AbilityKey)) return ["Choose which listed ability gets +2."];
  if (!ABILITIES.has(plusOne as AbilityKey) || !allowed.has(plusOne as AbilityKey)) return ["Choose which listed ability gets +1."];
  if (plusTwo === plusOne) return ["+2 and +1 go to two different abilities."];
  return [];
}

export function bumpedScores<T extends { key: string; score: number }>(abilities: T[], background: BackgroundDef, bump: ScoreBump): T[] {
  const bonus = new Map<string, number>();
  if (bump.mode === "even") {
    for (const key of background.abilities) bonus.set(key, 1);
  } else {
    bonus.set(bump.plusTwo.trim().toUpperCase(), 2);
    bonus.set(bump.plusOne.trim().toUpperCase(), 1);
  }
  return abilities.map((ability) => {
    const add = bonus.get(ability.key) || 0;
    if (!add) return ability;
    return { ...ability, score: Math.min(20, ability.score + add) };
  });
}

type BackgroundSheet = {
  choices?: Partial<CharacterChoices> & Record<string, unknown>;
  skills: { name: string; val?: string; proficient?: boolean; expertise?: boolean; override?: boolean; source?: string }[];
  traits: { title: string; body: string; source?: string }[];
};

export function applyBackgroundGrants(draft: BackgroundSheet, backgroundId: string, toolName: string): BackgroundDef | null {
  const background = backgroundById(backgroundId);
  if (!background) return null;
  const tool = backgroundToolName(background, toolName);
  if (background.toolChoice && !tool) return null;
  const choices = draft.choices && typeof draft.choices === "object" ? draft.choices : {};
  choices.background = background.id;
  choices.backgroundTool = tool;
  draft.choices = choices;
  const source = `background:${background.id}`;
  draft.skills = (draft.skills || []).filter((skill) => (skill.source || "") !== source);
  for (const name of background.skills) {
    const existing = draft.skills.find((skill) => skill.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.proficient = true;
      existing.override = false;
      existing.source = source;
      continue;
    }
    draft.skills.push({ name, val: "+0", proficient: true, override: false, source });
  }
  draft.traits = (draft.traits || []).filter((trait) => (trait.source || "") !== source);
  const skillLine = `Skill proficiencies: ${background.skills.join(" and ")}.`;
  const toolLine = `Tool proficiency: ${tool}.`;
  draft.traits.push({
    title: background.name,
    body: `${skillLine} ${toolLine} Ability scores: ${background.abilities.join(", ")}.`,
    source,
  });
  const featTitle = background.spellList ? `${background.feat} (${background.spellList})` : background.feat;
  if (!draft.traits.some((trait) => trait.title.toLowerCase() === featTitle.toLowerCase())) {
    draft.traits.push({ title: featTitle, body: backgroundFeatText(background), source });
  }
  return background;
}

export function backgroundOption(background: BackgroundDef, packageId: "A" | "B"): StartingOption {
  const pack = packageId === "A" ? background.optionA : background.optionB;
  const items = [...pack.items];
  const tool = background.tool || "Gaming Set";
  if (tool && !items.some((item) => item.name.toLowerCase() === tool.toLowerCase())) items.push({ name: tool });
  return { id: pack.id, label: pack.label, gold: pack.gold, items, note: `${background.name} equipment.` };
}
