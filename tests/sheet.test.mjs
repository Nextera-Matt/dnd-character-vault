import test from "node:test";
import assert from "node:assert/strict";
import { advanceSorcererFrom3To4, resolveCast, spendSpellSlot } from "../web/lib/sheet.ts";

function freshSlots() {
  return [
    { level: 1, total: 2, used: 0 },
    { level: 2, total: 1, used: 0 },
  ];
}

test("a cantrip does not change spell slots", () => {
  const slots = freshSlots();
  const before = structuredClone(slots);
  assert.equal(spendSpellSlot(slots, 0), null);
  assert.deepEqual(slots, before);

  const cast = resolveCast({ level: 0, free: 0, freeUsed: 0 }, before);
  assert.equal(cast.marked, null);
  assert.equal(cast.level, 0);
  assert.deepEqual(cast.slots, before);
});

test("a 1st-level cast marks a 1st-level pip", () => {
  const slots = freshSlots();
  const marked = spendSpellSlot(slots, 1);
  assert.deepEqual(marked, { level: 1 });
  assert.equal(slots.find((tier) => tier.level === 1).used, 1);
  assert.equal(slots.find((tier) => tier.level === 2).used, 0);
});

test("when 1st-level slots are full the next cast marks a 2nd-level pip", () => {
  const slots = [
    { level: 1, total: 2, used: 2 },
    { level: 2, total: 2, used: 0 },
    { level: 3, total: 1, used: 0 },
  ];
  const marked = spendSpellSlot(slots, 1);
  assert.deepEqual(marked, { level: 2 });
  assert.equal(slots.find((tier) => tier.level === 1).used, 2);
  assert.equal(slots.find((tier) => tier.level === 2).used, 1);
  assert.equal(slots.find((tier) => tier.level === 3).used, 0);
});

test("Shield's free use does not mark a slot the first time, and a later cast does", () => {
  const slots = freshSlots();
  const first = resolveCast({ level: 1, free: 1, freeUsed: 0 }, slots);
  assert.equal(first.marked, null);
  assert.equal(first.freeUsed, 1);
  assert.deepEqual(slots.map((tier) => tier.used), [0, 0]);
  assert.deepEqual(first.slots.map((tier) => tier.used), [0, 0]);

  const second = resolveCast({ level: 1, free: 1, freeUsed: first.freeUsed }, first.slots);
  assert.equal(second.marked, 1);
  assert.equal(second.freeUsed, 1);
  assert.equal(second.slots.find((tier) => tier.level === 1).used, 1);
  assert.equal(second.slots.find((tier) => tier.level === 2).used, 0);
});

test("with no slot left the pips stay unchanged", () => {
  const slots = [
    { level: 1, total: 1, used: 1 },
    { level: 2, total: 1, used: 1 },
  ];
  const before = structuredClone(slots);
  assert.equal(spendSpellSlot(slots, 1), null);
  assert.deepEqual(slots, before);

  const cast = resolveCast({ level: 1, free: 0, freeUsed: 0 }, before);
  assert.equal(cast.marked, null);
  assert.deepEqual(cast.slots, before);
});

test("a 2024 sorcerer going from 3 to 4 keeps proficiency, raises the table, and leaves the ASI unchosen", () => {
  const abilities = [
    { key: "STR", score: 8 },
    { key: "DEX", score: 14 },
    { key: "CON", score: 14 },
    { key: "INT", score: 12 },
    { key: "WIS", score: 10 },
    { key: "CHA", score: 16 },
  ];
  const slots = [
    { level: 1, total: 4, used: 2 },
    { level: 2, total: 2, used: 1 },
  ];
  const plan = advanceSorcererFrom3To4({ proficiency: 2, abilities, slots });

  assert.equal(plan.proficiency, 2);
  assert.equal(plan.sorceryPoints, 4);
  assert.equal(plan.preparedCount, 7);
  assert.deepEqual(plan.slots, [
    { level: 1, total: 4, used: 2 },
    { level: 2, total: 3, used: 1 },
  ]);
  assert.equal(plan.asi, "choice");
  assert.deepEqual(plan.abilities, abilities);
  assert.deepEqual(slots, [
    { level: 1, total: 4, used: 2 },
    { level: 2, total: 2, used: 1 },
  ]);
});
