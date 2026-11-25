// Class level-up behavior. node:test cannot load the catalog JSON import in
// web/lib/classes.ts, or its extensionless "./sheet" import, so this file
// registers a loader hook and then imports the real modules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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

const sheet = await import("../web/lib/sheet.ts");
const classes = await import("../web/lib/classes.ts");

const {
  detectSheetClass,
  derivedSkillVal,
  skillIsAuto,
  advanceSorcererFrom3To4,
  sorcererCantrips,
  sorcererPrepared,
} = sheet;

const {
  classById,
  classCatalog,
  levelRow,
  raiseSlots,
  lowerSlots,
  countedSpells,
  emptyChoices,
  writeChoice,
  activeChoices,
  picksGainedAt,
  asiKind,
  asiRecordedAt,
  abilityIncreasePrompt,
  applyAbilityIncrease,
} = classes;

function removalOffers(def, choices, leavingLevel) {
  return activeChoices(def, choices, leavingLevel).flatMap((choice) =>
    picksGainedAt(choices, choice, leavingLevel).map((pick) => pick.name),
  );
}

test("one class in the subtitle wins, two stay ambiguous until a class is saved, and innate sorcery is sorcerer", () => {
  assert.equal(
    detectSheetClass({
      subtitle: "Level 4 Sorcerer",
      traits: [{ title: "Notes", body: "once trained as a wizard" }],
      choices: { classId: "wizard" },
    }),
    "sorcerer",
  );

  assert.equal(detectSheetClass({ subtitle: "Fighter and Wizard" }), "ambiguous");
  assert.equal(
    detectSheetClass({ subtitle: "Fighter and Wizard", choices: { classId: "wizard" } }),
    "wizard",
  );

  assert.equal(detectSheetClass({ subtitle: "Aasimar · Innate Sorcery" }), "sorcerer");
});

test("sorcerer 3 to 4 yields the level 4 table, and Caelric's outside spells do not count", () => {
  const sorcerer = classById("sorcerer");
  assert.ok(sorcerer);
  const row = levelRow(sorcerer, 4);
  assert.ok(row);
  assert.equal(row.cantrips, 5);
  assert.equal(row.prepared, 7);
  assert.equal(row.proficiency, 2);
  assert.equal(row.resources["Sorcery Points"], "4");
  assert.deepEqual(
    row.slots.filter((tier) => tier.total > 0),
    [
      { level: 1, total: 4 },
      { level: 2, total: 3 },
    ],
  );

  const plan = advanceSorcererFrom3To4({
    proficiency: 2,
    abilities: [{ key: "CHA", score: 16 }],
    slots: [
      { level: 1, total: 4, used: 1 },
      { level: 2, total: 2, used: 0 },
    ],
  });
  assert.equal(plan.proficiency, 2);
  assert.equal(plan.sorceryPoints, 4);
  assert.equal(plan.preparedCount, 7);
  assert.deepEqual(plan.slots, [
    { level: 1, total: 4, used: 1 },
    { level: 2, total: 3, used: 0 },
  ]);

  const cantrips = [
    { name: "Fire Bolt", tag: "Sorcerer" },
    { name: "Ray of Frost", tag: "Sorcerer" },
    { name: "Light", tag: "Sorcerer" },
    { name: "Minor Illusion", tag: "Sorcerer" },
    { name: "Shocking Grasp", tag: "Sorcerer" },
    { name: "Mage Hand", tag: "Sorcerer" },
    { name: "Toll the Dead", tag: "Sorcerer" },
    { name: "Prestidigitation", tag: "Sorcerer" },
  ];
  const countedCantrips = sorcererCantrips(cantrips);
  assert.deepEqual(countedCantrips.map((card) => card.name), [
    "Fire Bolt",
    "Ray of Frost",
    "Light",
    "Minor Illusion",
    "Shocking Grasp",
  ]);
  assert.equal(countedSpells("sorcerer", "Sorcerer", cantrips, "cantrip").length, 5);
  for (const name of ["Mage Hand", "Toll the Dead", "Prestidigitation"]) {
    assert.equal(countedCantrips.some((card) => card.name === name), false);
  }

  const prepared = [
    { name: "Magic Missile", tag: "Sorcerer" },
    { name: "Shield", tag: "Sorcerer" },
    { name: "Detect Magic", tag: "Sorcerer" },
    { name: "Darkness", tag: "Sorcerer" },
  ];
  assert.deepEqual(sorcererPrepared(prepared).map((card) => card.name), ["Magic Missile"]);
  for (const name of ["Shield", "Detect Magic", "Darkness"]) {
    assert.equal(countedSpells("sorcerer", "Sorcerer", prepared, "prepared").some((card) => card.name === name), false);
  }
});

test("level-down refuses to drop a slot total below its used pips", () => {
  const sorcerer = classById("sorcerer");
  const from = levelRow(sorcerer, 4);
  const to = levelRow(sorcerer, 3);
  assert.ok(from && to);
  const slots = [
    { level: 1, total: 4, used: 2 },
    { level: 2, total: 3, used: 3 },
  ];
  const before = structuredClone(slots);
  const plan = lowerSlots(slots, from, to);

  assert.equal(plan.changed, false);
  assert.deepEqual(plan.slots.find((tier) => tier.level === 2), { level: 2, total: 3, used: 3 });
  assert.ok(plan.notes.some((note) => note.includes("3 used") && note.includes("not deleted")));
  assert.deepEqual(slots, before);
});

test("warlock pact slots are one tier at the table slot level", () => {
  const warlock = classById("warlock");
  assert.ok(warlock);
  const from = levelRow(warlock, 4);
  const to = levelRow(warlock, 5);
  assert.ok(from?.pact && to?.pact);
  assert.deepEqual(to.slots, [{ level: to.pact.slotLevel, total: to.pact.count }]);
  assert.equal(to.slots.length, 1);
  assert.equal(to.pact.slotLevel, 3);

  const raised = raiseSlots([{ level: 2, total: 2, used: 1 }], from, to);
  assert.deepEqual(raised, [{ level: 3, total: 2, used: 1 }]);
  assert.equal(raised.length, 1);
});

test("equipment JSON includes Dagger and Leather Armor", () => {
  for (const relative of ["web/public/data/srd-equipment.json", "public/data/srd-equipment.json"]) {
    const list = JSON.parse(readFileSync(join(root, relative), "utf8"));
    const dagger = list.find((item) => item.name === "Dagger");
    const leather = list.find((item) => item.name === "Leather Armor");
    assert.ok(dagger, relative);
    assert.ok(leather, relative);

    assert.equal(dagger.kind, "weapon");
    assert.equal(dagger.category, "Simple");
    assert.equal(dagger.range, "Melee");
    assert.equal(dagger.damage, "1d4 Piercing");
    assert.equal(dagger.mastery, "Nick");

    assert.equal(leather.kind, "armor");
    assert.equal(leather.category, "Light");
    assert.equal(leather.ac, "11 + Dex modifier");
    assert.equal(typeof leather.strength, "string");
    assert.equal(typeof leather.stealth, "string");
    assert.equal(typeof leather.weight, "string");
    assert.equal(typeof leather.cost, "string");
  }
});

test("saving Twinned Spell stores it on metamagic, and level-down offers only picks gained at the level being left", () => {
  const sorcerer = classById("sorcerer");
  assert.ok(sorcerer);
  const metamagic = sorcerer.choices.find((choice) => choice.id === "metamagic");
  assert.ok(metamagic);
  assert.equal(metamagic.storage, "metamagic");

  const choices = emptyChoices();
  writeChoice(choices, sorcerer, metamagic, ["Twinned Spell"], 2);
  assert.deepEqual(choices.metamagic, [{ name: "Twinned Spell", gainedAt: 2 }]);
  assert.equal(choices.picks.metamagic, undefined);

  writeChoice(choices, sorcerer, metamagic, ["Careful Spell", "Twinned Spell"], 2);
  writeChoice(
    choices,
    sorcerer,
    metamagic,
    ["Careful Spell", "Twinned Spell", "Distant Spell", "Quickened Spell"],
    10,
  );

  assert.deepEqual(
    choices.metamagic.map((pick) => ({ name: pick.name, gainedAt: pick.gainedAt })),
    [
      { name: "Careful Spell", gainedAt: 2 },
      { name: "Twinned Spell", gainedAt: 2 },
      { name: "Distant Spell", gainedAt: 10 },
      { name: "Quickened Spell", gainedAt: 10 },
    ],
  );
  assert.deepEqual(removalOffers(sorcerer, choices, 10), ["Distant Spell", "Quickened Spell"]);
  assert.deepEqual(removalOffers(sorcerer, choices, 2), ["Careful Spell", "Twinned Spell"]);
});

test("a second ability increase for the same level does not change scores", () => {
  const classesWithAsi = classCatalog().filter((def) => def.levels.some((row) => asiKind(def, row.level) === "asi"));
  assert.ok(classesWithAsi.length >= 12);

  const sorcerer = classById("sorcerer");
  assert.ok(sorcerer);
  assert.equal(asiKind(sorcerer, 4), "asi");

  const choices = emptyChoices();
  assert.equal(abilityIncreasePrompt(choices, 4), "unconfirmed");
  const start = [
    { key: "CON", score: 14, save: true },
    { key: "CHA", score: 16, save: true },
  ];
  const first = applyAbilityIncrease(start, choices, 4, { mode: "split", first: "CON", second: "CHA" });
  assert.equal(first.applied, true);
  assert.equal(first.abilities.find((ability) => ability.key === "CON").score, 15);
  assert.equal(first.abilities.find((ability) => ability.key === "CHA").score, 17);
  assert.equal(first.abilities[0].save, true);
  assert.equal(start[0].score, 14);
  assert.equal(abilityIncreasePrompt(choices, 4), "recorded");

  const second = applyAbilityIncrease(first.abilities, choices, 4, { mode: "split", first: "CON", second: "CHA" });
  assert.equal(second.applied, false);
  assert.equal(second.abilities.find((ability) => ability.key === "CON").score, 15);
  assert.equal(second.abilities.find((ability) => ability.key === "CHA").score, 17);

  const plusTwo = applyAbilityIncrease(second.abilities, choices, 4, { mode: "plusTwo", key: "CON" });
  assert.equal(plusTwo.applied, false);
  assert.equal(plusTwo.abilities.find((ability) => ability.key === "CON").score, 15);

  assert.equal(asiRecordedAt(choices, 4).name, "+1 CON and +1 CHA");
  assert.equal(abilityIncreasePrompt(choices, 4), "recorded");

  for (const def of classesWithAsi) {
    const level = def.levels.find((row) => asiKind(def, row.level) === "asi").level;
    const sheetChoices = emptyChoices();
    const abilities = [
      { key: "STR", score: 10 },
      { key: "CON", score: 10 },
    ];
    const applied = applyAbilityIncrease(abilities, sheetChoices, level, { mode: "plusTwo", key: "STR" });
    assert.equal(applied.applied, true, def.id);
    assert.equal(applied.abilities.find((ability) => ability.key === "STR").score, 12, def.id);
    const again = applyAbilityIncrease(applied.abilities, sheetChoices, level, { mode: "plusTwo", key: "STR" });
    assert.equal(again.applied, false, def.id);
    assert.equal(again.abilities.find((ability) => ability.key === "STR").score, 12, def.id);
    assert.equal(abilityIncreasePrompt(sheetChoices, level), "recorded", def.id);
    assert.equal(asiRecordedAt(sheetChoices, level).gainedAt, level);
  }
});

test("expertise doubles the proficiency bonus on an automatic skill", () => {
  const abilities = [
    { key: "STR", score: 10 },
    { key: "DEX", score: 10 },
    { key: "CON", score: 10 },
    { key: "INT", score: 10 },
    { key: "WIS", score: 10 },
    { key: "CHA", score: 10 },
  ];
  const skill = { name: "Perception", val: "+0", proficient: true, expertise: true, override: false };
  assert.equal(skillIsAuto(skill), true);
  const shown = skillIsAuto(skill) ? derivedSkillVal(abilities, 3, skill) : skill.val;
  assert.equal(shown, "+6");
  assert.equal(derivedSkillVal(abilities, 3, { name: "Perception", proficient: true, expertise: false }), "+3");
});
