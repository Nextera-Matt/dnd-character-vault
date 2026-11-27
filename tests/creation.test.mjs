import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(?:[cm]?js|json|ts)$/.test(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".json")) {
      return {
        format: "module",
        source: `export default ${readFileSync(new URL(url), "utf8")}`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const classes = await import("../web/lib/classes.ts");
const creation = await import("../web/lib/creation.ts");
const species = await import("../web/lib/species.ts");
const sheet = await import("../web/lib/sheet.ts");

const { classById, classCatalog, countedSpells, suggestAsi, choiceGaps } = classes;
const {
  standardArray,
  rollAbilitySet,
  assignmentFromSlots,
  assignAbilityScores,
  applyStartingPackage,
  attackForWeapon,
  sheetNeedsCreation,
  creationProfile,
  levelOneFeatureNotes,
  classSkillOffer,
  opensCreator,
  finishedCharacterName,
  acceptCharacterName,
  ensureStandardSkills,
  applySkillProficiencies,
  applyCreationArmorClass,
  repairLoadedSheet,
  syncAutomaticTotals,
} = creation;
const {
  applySpeciesGrants,
  detectSheetSpecies,
  originFeatNames,
  resolveSpeciesGrants,
  speciesCatalog,
  speciesClassSubtitle,
  speciesLevelEvent,
  wizardCantripNames,
} = species;
const { hasElvenLineage, SKILL_LIST, derivedSkillVal, shownSkillModifier } = sheet;

function blankAbilities() {
  return ["STR", "DEX", "CON", "INT", "WIS", "CHA"].map((key) => ({ key, score: 10, save: false }));
}

function blankSheet(overrides = {}) {
  return {
    abilities: blankAbilities(),
    gear: ["Starting item"],
    attacks: [],
    cantrips: [],
    prepared: [],
    ...overrides,
  };
}

test("standard array assignment writes the six scores", () => {
  const pool = standardArray();
  assert.deepEqual(pool, [15, 14, 13, 12, 10, 8]);
  const scores = assignmentFromSlots(pool, ["STR", "DEX", "CON", "INT", "WIS", "CHA"]);
  assert.ok(scores);
  const next = assignAbilityScores(blankAbilities(), scores);
  assert.deepEqual(next.map((ability) => ability.score), [15, 14, 13, 12, 10, 8]);
  assert.deepEqual(blankAbilities().map((ability) => ability.score), [10, 10, 10, 10, 10, 10]);
  assert.equal(next[0].save, false);
});

test("a rolled set can be assigned", () => {
  const faces = [6, 5, 4, 1, 6, 3, 3, 2, 5, 5, 4, 1, 4, 4, 3, 2, 3, 3, 3, 1, 2, 2, 2, 1];
  let index = 0;
  const rolls = rollAbilitySet(() => (faces[index++] - 1) / 6);
  assert.deepEqual(rolls, [15, 12, 14, 11, 9, 6]);
  const scores = assignmentFromSlots(rolls, ["CHA", "CON", "DEX", "WIS", "INT", "STR"]);
  assert.ok(scores);
  const next = assignAbilityScores(blankAbilities(), scores);
  assert.equal(next.find((ability) => ability.key === "CHA").score, 15);
  assert.equal(next.find((ability) => ability.key === "CON").score, 12);
  assert.equal(next.find((ability) => ability.key === "DEX").score, 14);
  assert.equal(next.find((ability) => ability.key === "STR").score, 6);
  assert.equal(blankAbilities().find((ability) => ability.key === "CHA").score, 10);
});

test("starting package adds gear without also adding the GP pile", () => {
  const profile = creationProfile("barbarian");
  assert.ok(profile);
  const pack = profile.options.find((option) => option.id === "A");
  const pile = profile.options.find((option) => option.id === "B");
  assert.ok(pack && pile);
  const abilities = assignAbilityScores(blankAbilities(), { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 10 });
  const result = applyStartingPackage(pack, abilities, 2);
  assert.equal(result.gold, 15);
  assert.notEqual(result.gold, pile.gold);
  const greataxe = result.gear.find((item) => item.name === "Greataxe");
  assert.ok(greataxe);
  assert.equal(greataxe.category, "weapon");
  assert.equal(greataxe.equipped, true);
  const handaxes = result.gear.find((item) => item.name === "Handaxe");
  assert.equal(handaxes?.qty, 4);
  assert.ok(result.gear.some((item) => item.name === "Explorer's Pack"));
  assert.equal(result.attacks.find((attack) => attack.name === "Greataxe")?.bonus, "+5");
  assert.equal(result.gear.some((item) => /gp/i.test(item.name)), false);

  const onlyGold = applyStartingPackage(pile, abilities, 2);
  assert.equal(onlyGold.gold, 75);
  assert.deepEqual(onlyGold.gear, []);
  assert.deepEqual(onlyGold.attacks, []);
});

test("a finesse weapon attack uses DEX when that score is higher", () => {
  const dex = blankAbilities().map((ability) => ({ ...ability, score: ability.key === "DEX" ? 16 : 10 }));
  const rapier = attackForWeapon("Rapier", dex, 2);
  assert.ok(rapier);
  assert.equal(rapier.bonus, "+5");
  assert.match(rapier.damage, /^1d8\+3/);

  const strength = blankAbilities().map((ability) => ({ ...ability, score: ability.key === "STR" ? 18 : ability.key === "DEX" ? 12 : 10 }));
  assert.equal(attackForWeapon("Rapier", strength, 2)?.bonus, "+6");

  const longsword = attackForWeapon("Longsword", dex, 2);
  assert.equal(longsword?.bonus, "+2");
  assert.match(longsword?.damage || "", /^1d8$/);
});

test("every class offers a gear package and a separate GP pile, and a filled sheet is left alone", () => {
  assert.equal(classCatalog().length, 12);
  for (const def of classCatalog()) {
    const profile = creationProfile(def.id);
    assert.ok(profile, def.id);
    assert.ok(profile.skillCount >= 2, def.id);
    const packs = profile.options.filter((option) => option.items.length > 0);
    const piles = profile.options.filter((option) => option.items.length === 0);
    assert.ok(packs.length >= 1, def.id);
    assert.equal(piles.length, 1, def.id);
    const result = applyStartingPackage(packs[0], blankAbilities(), 2);
    assert.notEqual(result.gold, piles[0].gold, def.id);
    assert.ok(result.gear.length >= packs[0].items.length, def.id);
    for (const item of result.gear) {
      if (item.category !== "weapon") continue;
      assert.equal(item.equipped, true, `${def.id} ${item.name}`);
      assert.ok(result.attacks.some((attack) => attack.name === item.name), `${def.id} ${item.name}`);
    }
    const notes = levelOneFeatureNotes(def);
    assert.ok(notes.length > 0, def.id);
    assert.equal(notes.some((note) => /subclass/i.test(note.title)), false, def.id);
  }

  assert.equal(sheetNeedsCreation(blankSheet()), true);
  const scored = blankSheet({
    abilities: assignAbilityScores(blankAbilities(), { STR: 15, DEX: 14, CON: 13, INT: 12, WIS: 10, CHA: 8 }),
  });
  assert.equal(sheetNeedsCreation(scored), false);
  assert.equal(sheetNeedsCreation(blankSheet({ gear: ["Spear", "2 Daggers"] })), false);
  assert.equal(sheetNeedsCreation(blankSheet({ attacks: [{ name: "Spear", bonus: "+4", damage: "1d6" }] })), false);
  assert.equal(sheetNeedsCreation(blankSheet({ prepared: [{ name: "Shield" }] })), false);
  assert.equal(sheetNeedsCreation(blankSheet({ cantrips: [{ name: "Mage Hand" }] })), false);
});

function speciesSheet(overrides = {}) {
  return {
    subtitle: "Species &middot; Class &middot; Background",
    vitals: { speed: 30, prof: 2 },
    abilities: blankAbilities(),
    skills: [{ name: "Skill", val: "+0", proficient: false }],
    languages: ["Common"],
    traits: [{ title: "New Trait", body: "Describe what it does." }],
    cantrips: [],
    prepared: [],
    choices: {},
    ...overrides,
  };
}

test("choosing Human records the chosen skill as a species grant", () => {
  const draft = speciesSheet();
  const before = draft.abilities.map((ability) => ability.score);
  const result = applySpeciesGrants(draft, { speciesId: "human", size: "Medium", skill: "Perception", feat: "Alert" }, "Fighter");
  assert.ok(result);
  assert.deepEqual(result.skills.map((skill) => skill.name), ["Perception"]);
  assert.equal(result.languages.length, 0);
  const perception = draft.skills.find((skill) => skill.name === "Perception");
  assert.ok(perception);
  assert.equal(perception.proficient, true);
  assert.equal(perception.source, "species:human");
  assert.equal(draft.skills.filter((skill) => skill.proficient).length, 1);
  assert.equal(draft.choices.species, "human");
  assert.equal(draft.choices.speciesSkills[0], "Perception");
  assert.equal(draft.vitals.speed, 30);
  assert.equal(draft.traits.some((trait) => trait.title === "Skillful" && /Perception/.test(trait.body)), true);
  assert.equal(draft.subtitle, "Human Fighter");
  assert.deepEqual(draft.abilities.map((ability) => ability.score), before);

  const refused = speciesSheet();
  applySpeciesGrants(refused, { speciesId: "human", size: "Medium", skill: "Thievery", feat: "Alert" }, "Fighter");
  assert.equal(refused.skills.some((skill) => skill.proficient), false);
});

test("a species with no skill grant does not mark a skill", () => {
  for (const speciesId of ["halfling", "dwarf", "orc", "goliath", "dragonborn"]) {
    const draft = speciesSheet();
    const result = applySpeciesGrants(draft, {
      speciesId,
      lineageId: speciesId === "dragonborn" ? "red" : speciesId === "goliath" ? "stone" : "",
    });
    assert.ok(result, speciesId);
    assert.deepEqual(result.skills, [], speciesId);
    assert.equal(draft.skills.some((skill) => skill.proficient), false, speciesId);
    assert.deepEqual(draft.languages, ["Common"], speciesId);
    assert.equal(draft.languages.includes("Dwarvish"), false, speciesId);
  }
  const halfling = resolveSpeciesGrants({ speciesId: "halfling" });
  assert.equal(halfling.darkvision, null);
  assert.equal(halfling.traits.some((trait) => trait.title === "Darkvision"), false);
  assert.equal(resolveSpeciesGrants({ speciesId: "aasimar" }), null);
  assert.deepEqual(speciesCatalog().map((entry) => entry.id), [
    "dragonborn",
    "dwarf",
    "elf",
    "gnome",
    "goliath",
    "halfling",
    "human",
    "orc",
    "tiefling",
  ]);
});

test("elf skill choice is only the three senses, and class skill count excludes a species skill", () => {
  const draft = speciesSheet();
  applySpeciesGrants(draft, {
    speciesId: "elf",
    lineageId: "high-elf",
    spellAbility: "CHA",
    skill: "Athletics",
    lineageCantrip: "Prestidigitation",
  }, "Sorcerer");
  assert.equal(draft.skills.some((skill) => skill.proficient), false);
  assert.equal(draft.cantrips.some((spell) => spell.name === "Detect Magic"), false);

  const granted = speciesSheet();
  applySpeciesGrants(granted, {
    speciesId: "elf",
    lineageId: "high-elf",
    spellAbility: "CHA",
    skill: "Perception",
    lineageCantrip: "Prestidigitation",
  }, "Sorcerer");
  assert.equal(granted.skills.find((skill) => skill.name === "Perception")?.proficient, true);
  assert.equal(granted.skills.filter((skill) => skill.proficient).length, 1);
  assert.equal(granted.cantrips.some((spell) => spell.name === "Prestidigitation" && spell.tag === "Species · Elven Lineage"), true);
  assert.equal(countedSpells("sorcerer", "Sorcerer", granted.cantrips, "cantrip").length, 0);
  assert.equal(granted.subtitle, "Elf Sorcerer");

  const fighter = creationProfile("fighter");
  const offer = classSkillOffer(fighter, ["Perception"]);
  assert.equal(offer.count, fighter.skillCount);
  assert.equal(offer.count, 2);
  assert.equal(offer.options.includes("Perception"), true);
  assert.equal(offer.options.length, fighter.skills.length);
  assert.deepEqual(offer.grantedOnList, ["Perception"]);
});

test("a filled sheet does not enter the creator, and a written subtitle stays", () => {
  assert.equal(opensCreator(blankSheet(), 0), true);
  assert.equal(opensCreator(blankSheet(), 2), false);
  const caelric = blankSheet({
    subtitle: "Elf Sorcerer &middot; Shadow Magic &middot; Sage",
    abilities: assignAbilityScores(blankAbilities(), { STR: 8, DEX: 14, CON: 15, INT: 11, WIS: 12, CHA: 15 }),
    gear: ["Spear"],
    cantrips: [{ name: "Prestidigitation", tag: "Elven Lineage" }],
    traits: [{ title: "Elven Lineage", body: "Prestidigitation cantrip." }],
  });
  assert.equal(sheetNeedsCreation(caelric), false);
  assert.equal(opensCreator(caelric, 0), false);
  assert.equal(speciesClassSubtitle(caelric.subtitle, "Human", "Fighter"), caelric.subtitle);
  assert.equal(detectSheetSpecies(caelric)?.id, "elf");
  assert.equal(hasElvenLineage({ choices: { species: "elf", speciesLineage: "high-elf" } }), true);
  assert.equal(hasElvenLineage({ choices: { species: "elf", speciesLineage: "drow" } }), false);
  assert.equal(hasElvenLineage(caelric), true);
  assert.equal(hasElvenLineage({ choices: { species: "human" }, traits: caelric.traits }), false);
  const levelThree = speciesLevelEvent("elf", "high-elf", 3);
  assert.equal(levelThree.spells[0].name, "Detect Magic");
  assert.equal(levelThree.spells[0].tag, "Species · Elven Lineage");
  assert.equal(speciesLevelEvent("elf", "", 3).spells.length, 0);
  const wizard = classById("wizard");
  assert.deepEqual(
    wizardCantripNames(),
    wizard.spells.filter((spell) => spell.level === 0).map((spell) => spell.name),
  );
  const feats = classes.featChoices("asi").filter((feat) => feat.category === "Origin").map((feat) => feat.name);
  assert.deepEqual(originFeatNames(), feats);
});

test("a blank or placeholder name is not finished, and a typed name is stored", () => {
  assert.equal(finishedCharacterName(""), null);
  assert.equal(finishedCharacterName("   "), null);
  assert.equal(finishedCharacterName("Character"), null);
  assert.equal(finishedCharacterName("character"), null);
  assert.equal(finishedCharacterName("New Character"), null);
  assert.equal(finishedCharacterName("Unnamed"), null);
  const draft = { charName: "New Character" };
  assert.equal(acceptCharacterName(draft, ""), false);
  assert.equal(acceptCharacterName(draft, "Character"), false);
  assert.equal(draft.charName, "New Character");
  assert.equal(acceptCharacterName(draft, "  Mira Thorn  "), true);
  assert.equal(draft.charName, "Mira Thorn");

  const namedBlank = blankSheet({ charName: "Mira Thorn" });
  assert.equal(opensCreator(namedBlank, 0), true);
  assert.equal(namedBlank.charName, "Mira Thorn");

  const caelric = blankSheet({
    charName: "Caelric Duskmere",
    abilities: assignAbilityScores(blankAbilities(), { STR: 8, DEX: 14, CON: 15, INT: 11, WIS: 12, CHA: 15 }),
    gear: ["Spear"],
    cantrips: [{ name: "Prestidigitation", tag: "Elven Lineage" }],
  });
  assert.equal(sheetNeedsCreation(caelric), false);
  assert.equal(opensCreator(caelric, 0), false);
  assert.equal(caelric.charName, "Caelric Duskmere");
  assert.equal(acceptCharacterName(caelric, "Character"), false);
  assert.equal(caelric.charName, "Caelric Duskmere");
});

test("ability suggestions follow that class's primary ability", () => {
  const tens = blankAbilities();
  const fighter = classById("fighter");
  assert.ok(fighter);
  const suggestion = suggestAsi(fighter.id, fighter.primaryAbilities, tens);
  assert.ok(suggestion);
  assert.equal(suggestion.first, "CON");
  assert.ok(suggestion.second === "STR" || suggestion.second === "DEX");
  assert.equal(/charisma/i.test(suggestion.reason), false);
  assert.match(suggestion.reason, /Strength or Dexterity/);

  const sorcerer = classById("sorcerer");
  assert.ok(sorcerer);
  const sorcery = suggestAsi(sorcerer.id, sorcerer.primaryAbilities, tens);
  assert.ok(sorcery);
  assert.equal(sorcery.second, "CHA");
  assert.match(sorcery.reason, /Charisma/);
  assert.match(sorcery.reason, /Sorcerer/);
});

function scoredAbilities(scores) {
  return blankAbilities().map((ability) => ({ ...ability, score: scores[ability.key] ?? ability.score }));
}

test("a barbarian with no armor gets Unarmored Defense, and the template subtitle drops Background", () => {
  const profile = creationProfile("barbarian");
  assert.ok(profile);
  const offer = classSkillOffer(profile, []);
  assert.deepEqual(offer.options, ["Animal Handling", "Athletics", "Intimidation", "Nature", "Perception", "Survival"]);
  assert.equal(offer.count, 2);

  const draft = speciesSheet({
    abilities: scoredAbilities({ STR: 16, DEX: 12, CON: 14 }),
    gear: [],
    choices: { classId: "barbarian" },
    vitals: { ac: 10, speed: 30, prof: 2, level: 1, init: "+0", initOverride: false },
  });
  applySpeciesGrants(draft, { speciesId: "dragonborn", lineageId: "bronze" }, "Barbarian");
  assert.equal(draft.subtitle, "Dragonborn Barbarian");
  assert.equal(/\bBackground\b/.test(draft.subtitle), false);
  applyCreationArmorClass(draft);
  assert.equal(draft.vitals.ac, 13);

  const monk = {
    subtitle: "Human Monk",
    choices: { classId: "monk" },
    abilities: scoredAbilities({ DEX: 12, WIS: 14 }),
    gear: [],
    vitals: { ac: 10 },
  };
  applyCreationArmorClass(monk);
  assert.equal(monk.vitals.ac, 13);

  const fighter = creationProfile("fighter");
  const mail = fighter.options.find((option) => option.id === "A");
  const packed = applyStartingPackage(mail, scoredAbilities({ STR: 16, DEX: 12 }), 2);
  const armored = {
    subtitle: "Human Fighter",
    choices: { classId: "fighter" },
    abilities: scoredAbilities({ STR: 16, DEX: 12 }),
    gear: packed.gear,
    vitals: { ac: 10 },
  };
  applyCreationArmorClass(armored);
  assert.equal(armored.vitals.ac, 16);

  const loaded = repairLoadedSheet({
    subtitle: "Dragonborn Barbarian &middot; Background",
    choices: { species: "dragonborn", classId: "barbarian" },
    abilities: scoredAbilities({ STR: 16, DEX: 12, CON: 14 }),
    gear: [],
    skills: [
      { name: "Survival", val: "+0", proficient: true, override: false },
      { name: "Intimidation", val: "+0", proficient: true, override: false },
    ],
    vitals: { ac: 10, level: 1, prof: 2 },
  });
  assert.equal(loaded.subtitle, "Dragonborn Barbarian");
  assert.equal(loaded.vitals.ac, 13);
  assert.equal(loaded.skills.filter((skill) => skill.name === "Acrobatics").length, 1);
});

test("barbarian creation keeps every standard skill and marks only the two chosen", () => {
  const draft = speciesSheet({
    abilities: scoredAbilities({ STR: 16, DEX: 12, CON: 14, CHA: 10, WIS: 10 }),
    vitals: { speed: 30, prof: 2 },
  });
  applySpeciesGrants(draft, { speciesId: "dragonborn", lineageId: "bronze" }, "Barbarian");
  assert.deepEqual(resolveSpeciesGrants({ speciesId: "dragonborn", lineageId: "bronze" }).skills, []);
  draft.skills = applySkillProficiencies(draft.skills, ["Survival", "Intimidation"]);
  for (const name of SKILL_LIST) {
    assert.equal(draft.skills.some((skill) => skill.name === name), true, name);
  }
  const proficient = draft.skills.filter((skill) => skill.proficient).map((skill) => skill.name).sort();
  assert.deepEqual(proficient, ["Intimidation", "Survival"]);
  const acrobatics = draft.skills.find((skill) => skill.name === "Acrobatics");
  assert.equal(acrobatics.proficient, false);
  assert.equal(acrobatics.override, false);
  assert.equal(derivedSkillVal(draft.abilities, draft.vitals.prof, acrobatics), "+1");
  assert.equal(shownSkillModifier(draft.abilities, draft.vitals.prof, acrobatics), "+1");
});

test("raising Strength updates an automatic skill and an overridden skill stays put", () => {
  const draft = {
    subtitle: "Dragonborn Barbarian",
    choices: { classId: "barbarian" },
    abilities: scoredAbilities({ STR: 10, DEX: 12, CON: 14 }),
    gear: [],
    skills: ensureStandardSkills([
      { name: "Athletics", val: "+0", proficient: false, override: false },
      { name: "Intimidation", val: "+5", proficient: true, override: true },
    ]),
    vitals: { ac: 13, init: "+1", initOverride: false, prof: 2 },
  };
  const athletics = () => draft.skills.find((skill) => skill.name === "Athletics");
  const intimidation = () => draft.skills.find((skill) => skill.name === "Intimidation");
  assert.equal(shownSkillModifier(draft.abilities, draft.vitals.prof, athletics()), "+0");

  const beforeStrength = draft.abilities.map((ability) => ({ key: ability.key, score: ability.score }));
  draft.abilities.find((ability) => ability.key === "STR").score = 14;
  syncAutomaticTotals(draft, beforeStrength);
  assert.equal(athletics().val, "+2");
  assert.equal(shownSkillModifier(draft.abilities, draft.vitals.prof, athletics()), "+2");
  assert.equal(intimidation().val, "+5");
  assert.equal(draft.vitals.ac, 13);

  const beforeConstitution = draft.abilities.map((ability) => ({ key: ability.key, score: ability.score }));
  draft.abilities.find((ability) => ability.key === "CON").score = 16;
  syncAutomaticTotals(draft, beforeConstitution);
  assert.equal(draft.vitals.ac, 14);
  assert.equal(athletics().val, "+2");
  assert.equal(intimidation().val, "+5");
  assert.equal(shownSkillModifier(draft.abilities, draft.vitals.prof, intimidation()), "+5");
});

function caelricSeed() {
  return {
    charName: "Caelric Duskmere",
    subtitle: "Elf Sorcerer &middot; Shadow Magic &middot; Sage",
    vitals: { ac: 14, hpCur: 8, hpMax: 8, speed: 30, init: "+2", prof: 2, gold: 36 },
    abilities: [
      { key: "STR", score: 8, save: false },
      { key: "DEX", score: 14, save: false },
      { key: "CON", score: 15, save: true },
      { key: "INT", score: 11, save: false },
      { key: "WIS", score: 12, save: false },
      { key: "CHA", score: 15, save: true },
    ],
    skills: [
      { name: "Arcana", val: "+2" },
      { name: "History", val: "+2" },
      { name: "Insight", val: "+3" },
      { name: "Persuasion", val: "+4" },
      { name: "Perception", val: "+1" },
      { name: "Stealth", val: "+2" },
    ],
    languages: ["Common", "Elvish", "Infernal"],
    traits: [
      { title: "Darkvision, Fey Ancestry, Keen Senses (Perception), Trance", body: "Standard Elf traits: Darkvision 60 ft, advantage on saves vs. being Charmed, proficiency in Perception, and the ability to trance instead of sleeping." },
      { title: "Innate Sorcery", body: "Bonus action, 1 minute: advantage on spell attack rolls, +1 spell save DC. 2 uses, refills on Long Rest." },
    ],
    slots: { total: 2, used: 0 },
    attacks: [{ name: "Spear", bonus: "+1", damage: "1d6" }],
    cantrips: [
      { name: "Fire Bolt", tag: "Sorcerer" },
      { name: "Mage Hand", tag: "Magic Initiate" },
      { name: "Prestidigitation", tag: "Elven Lineage" },
    ],
    prepared: [
      { name: "Magic Missile", tag: "Sorcerer" },
      { name: "Shield", tag: "Magic Initiate — free 1/rest" },
    ],
    gear: [
      "Spear", "2 Daggers", "Arcane Focus — a shard of shadow-touched glass",
    ],
    quad: {
      trait: "I narrate what I'm observing under my breath.",
      ideal: "Knowledge.",
      bond: "The shadow-touched tome that changed me is still out there.",
      flaw: "I underestimate how much the power I channel has already changed me.",
    },
    backstoryHTML: "<p>I was an archivist.</p>",
  };
}

test("a seeded sorcerer sheet gains class id, proficiency, and choices without touching gear, spells, or notes", () => {
  const source = caelricSeed();
  const gear = structuredClone(source.gear);
  const cantrips = structuredClone(source.cantrips);
  const prepared = structuredClone(source.prepared);
  const attacks = structuredClone(source.attacks);
  const traits = structuredClone(source.traits);
  const quad = structuredClone(source.quad);
  const backstory = source.backstoryHTML;
  const vitals = structuredClone(source.vitals);
  const slots = structuredClone(source.slots);
  const languages = structuredClone(source.languages);

  const loaded = repairLoadedSheet(source);
  assert.equal(sheetNeedsCreation(loaded), false);
  assert.equal(opensCreator(loaded, 0), false);
  assert.equal(loaded.choices.classId, "sorcerer");
  assert.equal(loaded.choices.subclass, "");
  assert.deepEqual(loaded.choices.metamagic, []);
  assert.deepEqual(loaded.choices.expertise, []);
  assert.deepEqual(loaded.choices.picks, {});
  const sorcerer = classById("sorcerer");
  assert.deepEqual(choiceGaps(sorcerer, loaded.choices, 2).map((choice) => choice.id), ["metamagic"]);

  for (const name of ["Arcana", "History", "Insight", "Persuasion", "Perception"]) {
    const skill = loaded.skills.find((row) => row.name === name);
    assert.equal(skill.proficient, true, name);
    assert.equal(skill.expertise, undefined, name);
  }
  assert.equal(loaded.skills.find((row) => row.name === "Perception").val, "+1");
  assert.equal(loaded.skills.find((row) => row.name === "Arcana").val, "+2");
  assert.equal(loaded.skills.find((row) => row.name === "Stealth").proficient, undefined);
  assert.equal(loaded.skills.filter((row) => row.name === "Arcana").length, 1);
  assert.equal(loaded.skills.length, SKILL_LIST.length);

  assert.deepEqual(loaded.gear, gear);
  assert.deepEqual(loaded.cantrips, cantrips);
  assert.deepEqual(loaded.prepared, prepared);
  assert.deepEqual(loaded.attacks, attacks);
  assert.deepEqual(loaded.traits, traits);
  assert.deepEqual(loaded.quad, quad);
  assert.equal(loaded.backstoryHTML, backstory);
  assert.deepEqual(loaded.vitals, vitals);
  assert.deepEqual(loaded.slots, slots);
  assert.deepEqual(loaded.languages, languages);
  assert.equal(loaded.subtitle, "Elf Sorcerer &middot; Shadow Magic &middot; Sage");

  repairLoadedSheet(loaded);
  assert.equal(loaded.skills.filter((row) => row.name === "Arcana").length, 1);
  assert.equal(loaded.skills.length, SKILL_LIST.length);
  assert.deepEqual(loaded.gear, gear);
  assert.deepEqual(loaded.cantrips, cantrips);
  assert.deepEqual(loaded.prepared, prepared);
  assert.equal(loaded.skills.find((row) => row.name === "Perception").proficient, true);

  loaded.skills.find((row) => row.name === "Arcana").proficient = false;
  repairLoadedSheet(loaded);
  assert.equal(loaded.skills.find((row) => row.name === "Arcana").proficient, false);
  assert.equal(loaded.skills.filter((row) => row.name === "Persuasion").length, 1);

  const kept = caelricSeed();
  kept.skills.find((row) => row.name === "History").proficient = false;
  kept.choices = { metamagic: [{ name: "Twinned Spell", gainedAt: 2 }] };
  const again = repairLoadedSheet(kept);
  assert.equal(again.skills.find((row) => row.name === "History").proficient, false);
  assert.deepEqual(again.choices.metamagic, [{ name: "Twinned Spell", gainedAt: 2 }]);
  assert.equal(again.choices.classId, "sorcerer");
  repairLoadedSheet(again);
  assert.deepEqual(again.choices.metamagic, [{ name: "Twinned Spell", gainedAt: 2 }]);
  assert.equal(again.gear.length, gear.length);

  const savedClass = caelricSeed();
  savedClass.choices = { classId: "wizard" };
  assert.equal(repairLoadedSheet(savedClass).choices.classId, "wizard");

  const ambiguous = caelricSeed();
  ambiguous.subtitle = "Fighter and Wizard";
  assert.equal(repairLoadedSheet(ambiguous).choices.classId, "");

  const blank = repairLoadedSheet(blankSheet({ vitals: { ac: 10, prof: 2 } }));
  assert.equal(sheetNeedsCreation(blank), true);
  assert.equal(blank.choices, undefined);
});
