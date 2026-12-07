// Live sheet numbers. The catalog JSON and extensionless imports in web/lib
// need the same loader hook the other suites register.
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

const {
  applyDerived,
  applyHpChange,
  deriveCombat,
  scaleCantripDamage,
  spendResource,
  takeLongRest,
  takeShortRest,
} = await import("../web/lib/derive.ts");

function abilities(scores) {
  return ["STR", "DEX", "CON", "INT", "WIS", "CHA"].map((key, index) => ({ key, score: scores[index], save: false }));
}

function fighter(overrides = {}) {
  return {
    charName: "Brand",
    subtitle: "Human · Fighter",
    vitals: { ac: 18, hpCur: 12, hpMax: 12, speed: 30, init: "+2", prof: 2, gold: 0, level: 1 },
    abilities: abilities([16, 14, 14, 10, 10, 8]),
    skills: [{ name: "Athletics", val: "+5", proficient: true }],
    languages: ["Common"],
    traits: [],
    slots: [{ level: 1, total: 0, used: 0 }],
    attacks: [],
    cantrips: [],
    prepared: [],
    gear: [
      { name: "Longsword", category: "weapon", equipped: true },
      { name: "Chain Mail", category: "armor", equipped: true },
      { name: "Shield", category: "armor", equipped: true },
    ],
    quad: { trait: "", ideal: "", bond: "", flaw: "" },
    backstoryHTML: "",
    choices: { classId: "fighter" },
    ...overrides,
  };
}

function sorcerer(overrides = {}) {
  return fighter({
    subtitle: "Elf · Sorcerer",
    choices: { classId: "sorcerer", species: "elf" },
    vitals: { ac: 12, hpCur: 26, hpMax: 26, speed: 30, init: "+2", prof: 2, gold: 0, level: 4 },
    abilities: abilities([8, 14, 14, 10, 12, 17]),
    skills: [],
    gear: [],
    slots: [
      { level: 1, total: 4, used: 2 },
      { level: 2, total: 3, used: 1 },
    ],
    cantrips: [{ name: "Fire Bolt", tag: "Sorcerer", info: "", bonus: "+5", damage: "1d10", level: 0 }],
    prepared: [
      { name: "Scorching Ray", tag: "Sorcerer", info: "", bonus: "+5", damage: "2d6", level: 2 },
      { name: "Shield", tag: "Sorcerer", info: "", bonus: "", damage: "", level: 1, free: 1, freeUsed: 1 },
    ],
    ...overrides,
  });
}

test("an equipped weapon becomes an attack that follows Strength and proficiency", () => {
  const sheet = fighter();
  applyDerived(sheet);
  assert.equal(sheet.attacks.length, 1);
  assert.deepEqual(
    { name: sheet.attacks[0].name, bonus: sheet.attacks[0].bonus, damage: sheet.attacks[0].damage },
    { name: "Longsword", bonus: "+5", damage: "1d8+3" },
  );

  sheet.abilities[0].score = 18;
  sheet.vitals.level = 5;
  applyDerived(sheet);
  assert.equal(sheet.vitals.prof, 3);
  assert.equal(sheet.attacks[0].bonus, "+7");
  assert.equal(sheet.attacks[0].damage, "1d8+4");
});

test("a finesse weapon uses the higher of Strength and Dexterity", () => {
  const sheet = fighter({
    abilities: abilities([10, 16, 14, 10, 10, 8]),
    gear: [{ name: "Rapier", category: "weapon", equipped: true }],
  });
  applyDerived(sheet);
  assert.equal(sheet.attacks[0].bonus, "+5");
  assert.equal(sheet.attacks[0].damage, "1d8+3");
});

test("unequipping removes the attack the bag added, but keeps a row the player wrote", () => {
  const sheet = fighter({ attacks: [{ name: "Bite", bonus: "+4", damage: "1d6" }] });
  applyDerived(sheet);
  assert.deepEqual(sheet.attacks.map((attack) => attack.name), ["Bite", "Longsword"]);

  sheet.gear[0].equipped = false;
  applyDerived(sheet);
  assert.deepEqual(sheet.attacks.map((attack) => attack.name), ["Bite"]);
});

test("armor class follows worn armor and shield, then falls back to 10 + Dexterity", () => {
  const sheet = fighter();
  applyDerived(sheet);
  assert.equal(sheet.vitals.ac, 18);

  sheet.gear[2].equipped = false;
  applyDerived(sheet);
  assert.equal(sheet.vitals.ac, 16);

  sheet.gear[1].equipped = false;
  applyDerived(sheet);
  assert.equal(sheet.vitals.ac, 12);
});

test("light armor adds Dexterity and medium armor caps it at 2", () => {
  const light = fighter({ abilities: abilities([10, 18, 14, 10, 10, 8]), gear: [{ name: "Leather Armor", category: "armor", equipped: true }] });
  assert.equal(deriveCombat(light).ac, 15);
  const medium = fighter({ abilities: abilities([10, 18, 14, 10, 10, 8]), gear: [{ name: "Scale Mail", category: "armor", equipped: true }] });
  assert.equal(deriveCombat(medium).ac, 16);
});

test("barbarian and monk Unarmored Defense follow their abilities", () => {
  const barbarian = fighter({ subtitle: "Human · Barbarian", choices: { classId: "barbarian" }, abilities: abilities([16, 14, 16, 8, 10, 8]), gear: [] });
  assert.equal(deriveCombat(barbarian).ac, 15);
  const monk = fighter({ subtitle: "Human · Monk", choices: { classId: "monk" }, abilities: abilities([10, 16, 12, 8, 16, 8]), gear: [] });
  assert.equal(deriveCombat(monk).ac, 16);
});

test("a typed value stays as typed until Auto is turned back on", () => {
  const sheet = fighter();
  applyDerived(sheet);
  sheet.vitals.ac = 20;
  sheet.vitals.acOverride = true;
  sheet.gear[2].equipped = false;
  applyDerived(sheet);
  assert.equal(sheet.vitals.ac, 20);

  sheet.vitals.acOverride = false;
  applyDerived(sheet);
  assert.equal(sheet.vitals.ac, 16);
});

test("a typed attack keeps its numbers when scores change", () => {
  const sheet = fighter();
  applyDerived(sheet);
  sheet.attacks[0] = { ...sheet.attacks[0], bonus: "+6", damage: "1d8+4", override: true };
  sheet.abilities[0].score = 20;
  applyDerived(sheet);
  assert.equal(sheet.attacks[0].bonus, "+6");
  assert.equal(sheet.attacks[0].damage, "1d8+4");
});

test("an older sheet keeps numbers that differ from the rules and makes matching ones automatic", () => {
  const sheet = sorcerer({ vitals: { ac: 13, hpCur: 26, hpMax: 26, speed: 30, init: "+2", prof: 2, gold: 0, level: 4 } });
  applyDerived(sheet);
  assert.equal(sheet.vitals.acOverride, true);
  assert.equal(sheet.vitals.ac, 13);
  assert.equal(sheet.vitals.profOverride, false);
  assert.equal(sheet.vitals.slotsOverride, false);
  assert.equal(sheet.cantrips[0].override, false);
});

test("cantrip dice step up at levels 5, 11, and 17", () => {
  assert.equal(scaleCantripDamage("1d10", 4), "1d10");
  assert.equal(scaleCantripDamage("1d10", 5), "2d10");
  assert.equal(scaleCantripDamage("1d10", 11), "3d10");
  assert.equal(scaleCantripDamage("1d10", 17), "4d10");

  const sheet = sorcerer();
  applyDerived(sheet);
  sheet.vitals.level = 5;
  applyDerived(sheet);
  assert.equal(sheet.cantrips[0].damage, "2d10");
  assert.equal(sheet.prepared[0].damage, "2d6");
});

test("spell attack and save DC follow the class spellcasting ability and proficiency", () => {
  const sheet = sorcerer();
  applyDerived(sheet);
  const live = deriveCombat(sheet);
  assert.equal(live.spellAbility, "CHA");
  assert.equal(live.spellAttack, "+5");
  assert.equal(live.spellSaveDc, 13);

  sheet.abilities[5].score = 18;
  applyDerived(sheet);
  assert.equal(deriveCombat(sheet).spellSaveDc, 14);
  assert.equal(sheet.cantrips[0].bonus, "+6");
});

test("slot totals follow the class table and spent pips stay on a tier the table dropped", () => {
  const sheet = sorcerer();
  applyDerived(sheet);
  sheet.vitals.level = 5;
  applyDerived(sheet);
  assert.deepEqual(sheet.slots, [
    { level: 1, total: 4, used: 2 },
    { level: 2, total: 3, used: 1 },
    { level: 3, total: 2, used: 0 },
  ]);

  sheet.slots[2].used = 2;
  sheet.vitals.level = 1;
  applyDerived(sheet);
  assert.deepEqual(sheet.slots, [
    { level: 1, total: 2, used: 2 },
    { level: 2, total: 3, used: 1 },
    { level: 3, total: 2, used: 2 },
  ]);
});

test("species darkvision comes from the species and lineage", () => {
  assert.equal(deriveCombat(sorcerer()).darkvision, 60);
  assert.equal(deriveCombat(fighter()).darkvision, 0);
});

test("temporary hit points absorb damage first and healing stops at the maximum", () => {
  const vitals = { hpCur: 20, hpMax: 26, tempHp: 5 };
  applyHpChange(vitals, -8);
  assert.equal(vitals.tempHp, 0);
  assert.equal(vitals.hpCur, 17);
  applyHpChange(vitals, 100);
  assert.equal(vitals.hpCur, 26);
  applyHpChange(vitals, -100);
  assert.equal(vitals.hpCur, 0);
});

test("limited uses come from the class table and cannot go past the maximum", () => {
  const sheet = fighter({ vitals: { ac: 18, hpCur: 12, hpMax: 12, speed: 30, init: "+2", prof: 2, gold: 0, level: 5 } });
  applyDerived(sheet);
  const secondWind = deriveCombat(sheet).resources.find((counter) => counter.name === "Second Wind");
  assert.equal(secondWind.max, 3);
  for (let i = 0; i < 5; i += 1) spendResource(sheet, "Second Wind", 1);
  assert.equal(sheet.vitals.resourcesUsed["Second Wind"], 3);
});

test("a short rest returns one Second Wind and a long rest returns everything", () => {
  const sheet = fighter({ vitals: { ac: 18, hpCur: 4, hpMax: 12, speed: 30, init: "+2", prof: 2, gold: 0, level: 5, tempHp: 3, conditions: "Poisoned, Exhaustion 2" } });
  applyDerived(sheet);
  spendResource(sheet, "Second Wind", 1);
  spendResource(sheet, "Second Wind", 1);
  takeShortRest(sheet);
  assert.equal(sheet.vitals.resourcesUsed["Second Wind"], 1);

  takeLongRest(sheet);
  assert.equal(sheet.vitals.hpCur, 12);
  assert.equal(sheet.vitals.tempHp, 0);
  assert.deepEqual(sheet.vitals.resourcesUsed, {});
  assert.equal(sheet.vitals.conditions, "Exhaustion 1, Poisoned");
});

test("a long rest clears used slots and free casts; a short rest leaves a sorcerer's slots", () => {
  const sheet = sorcerer();
  applyDerived(sheet);
  takeShortRest(sheet);
  assert.equal(sheet.slots[0].used, 2);
  takeLongRest(sheet);
  assert.ok(sheet.slots.every((tier) => tier.used === 0));
  assert.equal(sheet.prepared[1].freeUsed, 0);
});

test("a warlock's pact slots come back on a short rest", () => {
  const sheet = fighter({
    subtitle: "Tiefling · Warlock",
    choices: { classId: "warlock" },
    gear: [],
    vitals: { ac: 12, hpCur: 30, hpMax: 30, speed: 30, init: "+2", prof: 3, gold: 0, level: 5 },
    slots: [{ level: 3, total: 2, used: 2 }],
  });
  applyDerived(sheet);
  takeShortRest(sheet);
  assert.deepEqual(sheet.slots, [{ level: 3, total: 2, used: 0 }]);
});
