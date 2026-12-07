import { classById, classCatalog, levelRow, readChoices, type AbilityKey, type ClassDef, type ClassLevelRow } from "./classes";
import { attackForWeapon, equippedWeaponNames, formulaArmorClass } from "./creation";
import { readConditions, writeConditions } from "./conditions";
import { detectSheetSpecies, lineageOption } from "./species";
import {
  abilityScore,
  characterLevel,
  derivedInit,
  derivedSkillVal,
  detectSheetClass,
  fmtMod,
  jackOfAllTradesBonus,
  knownSpellRoll,
  mod,
  normalizeSlots,
  noteJackOfAllTrades,
} from "./sheet";
import type { Attack, CharacterData, SlotTier, SpellCard } from "./types";

export type ResourceCounter = { name: string; max: number; used: number; shortRest: "all" | "one" | null };

export type DerivedCombat = {
  classId: string;
  level: number | null;
  /** Null when the class or level is unknown, so the stored bonus stands. */
  proficiency: number | null;
  ac: number;
  initiative: string;
  spellAbility: AbilityKey | null;
  spellAttack: string | null;
  spellSaveDc: number | null;
  /** Null when the class table cannot say (unknown class or level). */
  slotTotals: { level: number; total: number }[] | null;
  pactSlots: boolean;
  resources: ResourceCounter[];
  darkvision: number;
};

/** Class-table resources that are spent and recovered, as opposed to dice sizes or bonuses. */
const COUNTED_RESOURCES: Record<string, "all" | "one" | null> = {
  Rages: "one",
  "Channel Divinity": "one",
  "Wild Shape": "one",
  "Second Wind": "one",
  "Focus Points": "all",
  "Sorcery Points": null,
  "Favored Enemy": null,
};

function sheetClass(sheet: CharacterData): ClassDef | undefined {
  const detected = detectSheetClass(sheet);
  if (detected === "unknown" || detected === "ambiguous") return undefined;
  return classById(detected);
}

function currentRow(def: ClassDef | undefined, level: number | null): ClassLevelRow | undefined {
  if (!def || level == null) return undefined;
  return levelRow(def, level);
}

function proficiencyFor(sheet: CharacterData, row: ClassLevelRow | undefined): number {
  if (row && sheet.vitals.profOverride !== true) return row.proficiency;
  return Number(sheet.vitals.prof) || 0;
}

function darkvisionRange(sheet: CharacterData): number {
  const species = detectSheetSpecies(sheet);
  if (!species) return 0;
  const lineage = species.lineage ? lineageOption(species, readChoices(sheet.choices).speciesLineage) : undefined;
  return lineage?.darkvision ?? species.darkvision ?? 0;
}

function resourceCounters(sheet: CharacterData, def: ClassDef | undefined, row: ClassLevelRow | undefined): ResourceCounter[] {
  const used = sheet.vitals.resourcesUsed || {};
  const counters: ResourceCounter[] = [];
  for (const [name, value] of Object.entries(row?.resources || {})) {
    if (!(name in COUNTED_RESOURCES)) continue;
    const max = Math.floor(Number(value));
    if (!Number.isFinite(max) || max <= 0) continue;
    counters.push({ name, max, used: Math.min(max, Math.max(0, Math.floor(Number(used[name]) || 0))), shortRest: COUNTED_RESOURCES[name] });
  }
  if (def?.id === "bard" && row) {
    const max = Math.max(1, mod(abilityScore(sheet.abilities, "CHA")));
    const name = "Bardic Inspiration";
    counters.push({ name, max, used: Math.min(max, Math.max(0, Math.floor(Number(used[name]) || 0))), shortRest: row.level >= 5 ? "all" : null });
  }
  return counters;
}

export function deriveCombat(sheet: CharacterData): DerivedCombat {
  const def = sheetClass(sheet);
  const level = characterLevel(sheet);
  const row = currentRow(def, level);
  const proficiency = proficiencyFor(sheet, row);
  const choices = readChoices(sheet.choices);
  const spellAbility = def?.spellcastingAbility ?? null;
  const spellMod = spellAbility ? mod(abilityScore(sheet.abilities, spellAbility)) : 0;
  return {
    classId: def?.id ?? "",
    level,
    proficiency: row ? row.proficiency : null,
    ac: formulaArmorClass(def?.id ?? "", sheet.abilities, sheet.gear, choices.subclass, choices.fightingStyle.map((pick) => pick.name)),
    initiative: derivedInit(sheet.abilities, jackOfAllTradesBonus(sheet, proficiency)),
    spellAbility,
    spellAttack: spellAbility ? fmtMod(proficiency + spellMod) : null,
    spellSaveDc: spellAbility ? 8 + proficiency + spellMod : null,
    slotTotals: row ? row.slots.filter((tier) => tier.total > 0).map((tier) => ({ level: tier.level, total: tier.total })) : null,
    pactSlots: Boolean(row?.pact),
    resources: resourceCounters(sheet, def, row),
    darkvision: darkvisionRange(sheet),
  };
}

function cantripSteps(level: number | null): number {
  return level == null ? 0 : [5, 11, 17].filter((at) => level >= at).length;
}

/** Eldritch Blast adds beams, not dice. Every other cantrip adds one die at levels 5, 11, and 17. */
export function scaleCantripDamage(base: string, level: number | null, spellName = ""): string {
  if (/^eldritch blast$/i.test(spellName.trim())) return base;
  const steps = cantripSteps(level);
  if (steps === 0) return base;
  return base.replace(/^(\d*)d(\d+)/i, (_match, count: string, sides: string) => `${(Number(count) || 1) + steps}d${sides}`);
}

/** One beam at levels 1–4, then another at 5, 11, and 17. Each beam is still one attack for 1d10. */
export function eldritchBlastBeams(level: number | null): number {
  return 1 + cantripSteps(level);
}

const SPECIES_TAG = /lineage|legacy|species|racial|ancestry/i;

/** Which ability a spell card casts with: the class named in its tag, the species choice, or the sheet's class. */
export function spellAbilityForCard(sheet: CharacterData, card: { tag?: string }, classAbility: AbilityKey | null): AbilityKey | null {
  const tag = card.tag || "";
  const named = classCatalog().find((def) => new RegExp(`\\b${def.name}\\b`, "i").test(tag));
  if (named?.spellcastingAbility) return named.spellcastingAbility;
  const species = detectSheetSpecies(sheet);
  if (SPECIES_TAG.test(tag) || (species && new RegExp(`\\b${species.name}\\b`, "i").test(tag))) {
    const chosen = readChoices(sheet.choices).speciesSpellAbility;
    if (chosen === "INT" || chosen === "WIS" || chosen === "CHA") return chosen;
  }
  return classAbility;
}

/** To-hit and damage a known spell should show, or null when the spell has no stored roll. */
export function derivedSpellRoll(
  sheet: CharacterData,
  card: SpellCard,
  proficiency: number,
  classAbility: AbilityKey | null,
  level: number | null,
): { bonus: string; damage: string; beams?: number } | null {
  const roll = knownSpellRoll(card.name || "");
  if (!roll) return null;
  const ability = spellAbilityForCard(sheet, card, classAbility);
  const bonus = roll.attack && ability ? fmtMod(proficiency + mod(abilityScore(sheet.abilities, ability))) : "";
  const eldritch = Boolean(roll.beams);
  const damage = (card.level || 0) === 0 ? scaleCantripDamage(roll.damage, level, eldritch ? card.name || "" : "") : roll.damage;
  return { bonus, damage, ...(eldritch ? { beams: eldritchBlastBeams(level) } : {}) };
}

function sameSlotTotals(current: SlotTier[], target: { level: number; total: number }[]): boolean {
  const live = current.filter((tier) => tier.total > 0);
  if (live.length !== target.length) return false;
  return target.every((tier) => live.some((row) => row.level === tier.level && row.total === tier.total));
}

/**
 * An override flag that was never stored is settled once: a value that already
 * matches the formula becomes automatic, anything else is kept as typed.
 */
function settle(flag: boolean | undefined, matches: boolean): boolean {
  return flag === undefined ? !matches : flag;
}

function applyProficiency(draft: CharacterData, derived: DerivedCombat): void {
  if (derived.proficiency == null) return;
  draft.vitals.profOverride = settle(draft.vitals.profOverride, Number(draft.vitals.prof) === derived.proficiency);
  if (!draft.vitals.profOverride) draft.vitals.prof = derived.proficiency;
}

function applySkillsAndInit(draft: CharacterData): void {
  const prof = Number(draft.vitals.prof) || 0;
  noteJackOfAllTrades(draft.abilities, jackOfAllTradesBonus(draft, prof));
  for (const skill of draft.skills || []) {
    const formula = derivedSkillVal(draft.abilities, prof, skill);
    skill.override = settle(skill.override, skill.val === formula);
    if (!skill.override) skill.val = formula;
  }
  const init = derivedInit(draft.abilities);
  draft.vitals.initOverride = settle(draft.vitals.initOverride, draft.vitals.init === init);
  if (!draft.vitals.initOverride) draft.vitals.init = init;
}

function applyArmorClass(draft: CharacterData, derived: DerivedCombat): void {
  draft.vitals.acOverride = settle(draft.vitals.acOverride, Number(draft.vitals.ac) === derived.ac);
  if (!draft.vitals.acOverride) draft.vitals.ac = derived.ac;
}

function attackContext(draft: CharacterData): { classId: string; level: number | null; gear: unknown; fightingStyles: string[] } {
  const detected = detectSheetClass(draft);
  const choices = readChoices(draft.choices);
  return {
    classId: detected === "unknown" || detected === "ambiguous" ? "" : detected,
    level: characterLevel(draft),
    gear: draft.gear,
    fightingStyles: choices.fightingStyle.map((pick) => pick.name),
  };
}

function applyAttacks(draft: CharacterData): void {
  const prof = Number(draft.vitals.prof) || 0;
  const context = attackContext(draft);
  const equipped = equippedWeaponNames(draft.gear);
  const equippedKeys = new Set(equipped.map((name) => name.toLowerCase()));
  const kept: Attack[] = [];
  for (const attack of draft.attacks || []) {
    const key = (attack.name || "").trim().toLowerCase();
    if (attack.fromGear && !equippedKeys.has(key)) continue;
    const formula = attackForWeapon(attack.name || "", draft.abilities, prof, context);
    if (formula) {
      attack.override = settle(attack.override, attack.bonus === formula.bonus && attack.damage === formula.damage);
      if (!attack.override) {
        attack.bonus = formula.bonus;
        attack.damage = formula.damage;
        if (!(attack.range || "").trim()) attack.range = formula.range || "";
      }
    }
    kept.push(attack);
  }
  for (const name of equipped) {
    if (kept.some((attack) => (attack.name || "").trim().toLowerCase() === name.toLowerCase())) continue;
    const formula = attackForWeapon(name, draft.abilities, prof, context);
    if (formula) kept.push({ ...formula, override: false, fromGear: true });
  }
  draft.attacks = kept;
}

function applySpells(draft: CharacterData, derived: DerivedCombat): void {
  const prof = Number(draft.vitals.prof) || 0;
  for (const card of [...(draft.cantrips || []), ...(draft.prepared || [])]) {
    const formula = derivedSpellRoll(draft, card, prof, derived.spellAbility, derived.level);
    if (!formula) continue;
    card.override = settle(card.override, (card.bonus || "") === formula.bonus && (card.damage || "") === formula.damage);
    if (card.override) continue;
    card.bonus = formula.bonus;
    card.damage = formula.damage;
    if (formula.beams) card.info = beamNote(card.info, formula.beams);
  }
}

function beamNote(info: string | undefined, beams: number): string {
  const note = beams === 1 ? "1 beam" : `${beams} beams`;
  const rest = (info || "").replace(/^\d+ beams?(?:\. )?/, "").trim();
  return rest ? `${note}. ${rest}` : note;
}

function spentCount(used: number): number {
  const n = Math.floor(Number(used) || 0);
  return n > 0 ? n : 0;
}

/**
 * Rebuilds slot totals from the class table without throwing away spent pips.
 * A tier lowerSlots would keep (used above the new total, including a tier the
 * table dropped) stays as stored. A pact tier that moved level carries its
 * spent count onto the new level, clamped to the new total.
 */
function applySlotTotals(current: SlotTier[], totals: { level: number; total: number }[], pact: boolean): SlotTier[] {
  if (pact) return applyPactSlots(current, totals);
  const next = totals.map((tier) => {
    const existing = current.find((row) => row.level === tier.level);
    const used = spentCount(existing?.used ?? 0);
    if (existing && used > tier.total) return { level: existing.level, total: existing.total, used: existing.used };
    return { level: tier.level, total: tier.total, used: Math.min(used, tier.total) };
  });
  for (const row of current) {
    if (next.some((tier) => tier.level === row.level)) continue;
    if (spentCount(row.used) > 0) next.push({ level: row.level, total: row.total, used: row.used });
  }
  return next.sort((a, b) => a.level - b.level);
}

function applyPactSlots(current: SlotTier[], totals: { level: number; total: number }[]): SlotTier[] {
  const target = totals.find((tier) => tier.total > 0);
  if (!target) return current.filter((row) => spentCount(row.used) > 0).map((row) => ({ ...row }));
  const same = current.find((row) => row.level === target.level);
  const others = current.filter((row) => row !== same && (row.total > 0 || spentCount(row.used) > 0));
  if (same && spentCount(same.used) > target.total) {
    const kept = others.filter((row) => spentCount(row.used) > 0).map((row) => ({ ...row }));
    return [{ ...same }, ...kept].sort((a, b) => a.level - b.level);
  }
  let used = spentCount(same?.used ?? 0);
  let carried: SlotTier | undefined;
  if ((same?.total ?? 0) <= 0 && others.length === 1 && others[0].level !== target.level) {
    carried = others[0];
    used = spentCount(carried.used);
  }
  const pactTier = { level: target.level, total: target.total, used: Math.min(used, target.total) };
  const kept = others.filter((row) => row !== carried && spentCount(row.used) > 0).map((row) => ({ ...row }));
  return [pactTier, ...kept].sort((a, b) => a.level - b.level);
}

function applySlots(draft: CharacterData, derived: DerivedCombat): void {
  if (!derived.slotTotals) return;
  const current = normalizeSlots(draft.slots);
  draft.vitals.slotsOverride = settle(draft.vitals.slotsOverride, sameSlotTotals(current, derived.slotTotals));
  if (draft.vitals.slotsOverride) return;
  draft.slots = applySlotTotals(current, derived.slotTotals, derived.pactSlots);
}

function applyResources(draft: CharacterData, derived: DerivedCombat): void {
  const used: Record<string, number> = {};
  for (const counter of derived.resources) if (counter.used > 0) used[counter.name] = counter.used;
  draft.vitals.resourcesUsed = used;
  const sorcery = derived.resources.find((counter) => counter.name === "Sorcery Points");
  if (sorcery && typeof draft.vitals.sorceryPoints === "number") draft.vitals.sorceryPoints = sorcery.max;
}

/**
 * Rewrites every number the rules decide from the player's choices: proficiency,
 * skills, initiative, AC, weapon attacks, known spell rolls, slot totals, and
 * limited-use counters. Values marked as overrides are left as typed.
 */
export function applyDerived(draft: CharacterData): void {
  if (!draft?.vitals || !Array.isArray(draft.abilities)) return;
  applyProficiency(draft, deriveCombat(draft));
  applySkillsAndInit(draft);
  const derived = deriveCombat(draft);
  applyArmorClass(draft, derived);
  applyAttacks(draft);
  applySpells(draft, derived);
  applySlots(draft, derived);
  applyResources(draft, derived);
}

/** Damage spends temporary hit points first. Healing stops at the maximum and does not restore temporary hit points. */
export function applyHpChange(vitals: CharacterData["vitals"], amount: number): void {
  const change = Math.trunc(amount);
  if (change < 0) {
    const temp = Math.max(0, Math.floor(Number(vitals.tempHp) || 0));
    const absorbed = Math.min(temp, -change);
    vitals.tempHp = temp - absorbed;
    vitals.hpCur = Math.max(0, vitals.hpCur - (-change - absorbed));
    return;
  }
  vitals.hpCur = Math.min(vitals.hpMax, vitals.hpCur + change);
}

export function spendResource(draft: CharacterData, name: string, delta: number): void {
  const counter = deriveCombat(draft).resources.find((entry) => entry.name === name);
  if (!counter) return;
  const used = Math.min(counter.max, Math.max(0, counter.used + delta));
  draft.vitals.resourcesUsed = { ...(draft.vitals.resourcesUsed || {}), [name]: used };
}

/** Short Rest: Pact Magic slots, Focus Points, and one use of each resource that recovers that way. */
export function takeShortRest(draft: CharacterData): void {
  const derived = deriveCombat(draft);
  const used = { ...(draft.vitals.resourcesUsed || {}) };
  for (const counter of derived.resources) {
    if (counter.shortRest === "all") used[counter.name] = 0;
    else if (counter.shortRest === "one") used[counter.name] = Math.max(0, counter.used - 1);
  }
  draft.vitals.resourcesUsed = used;
  if (derived.pactSlots) draft.slots = normalizeSlots(draft.slots).map((tier) => ({ ...tier, used: 0 }));
}

/** Long Rest: full hit points, no temporary hit points, every slot and use back, and one level of Exhaustion removed. */
export function takeLongRest(draft: CharacterData): void {
  draft.vitals.hpCur = draft.vitals.hpMax;
  draft.vitals.tempHp = 0;
  draft.vitals.resourcesUsed = {};
  draft.slots = normalizeSlots(draft.slots).map((tier) => ({ ...tier, used: 0 }));
  for (const card of [...(draft.cantrips || []), ...(draft.prepared || [])]) card.freeUsed = 0;
  const { active, other } = readConditions(draft.vitals.conditions);
  const next = active.flatMap((entry) => {
    if (entry.name !== "Exhaustion") return [entry];
    const level = (entry.level || 1) - 1;
    return level > 0 ? [{ ...entry, level }] : [];
  });
  draft.vitals.conditions = writeConditions(next, other);
}
