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

const { classById, classCatalog, suggestAsi } = classes;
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
} = creation;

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
