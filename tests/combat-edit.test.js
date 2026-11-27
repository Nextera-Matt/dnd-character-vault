// The combat-state rules a GM or owner applies from the session or table.
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyCombatEdit, spellFreeUses } = require('../character-data');

function sheet(vitals = {}, slots = [{ level: 1, total: 4, used: 1 }]) {
  return { charName: 'Vessa', vitals: { ac: 14, hpCur: 20, hpMax: 31, conditions: '', ...vitals }, slots };
}

test('damage comes off temp HP before hit points', () => {
  const result = applyCombatEdit(sheet({ tempHp: 5 }), { hpChange: -8 });
  assert.equal(result.ok, true);
  assert.equal(result.data.vitals.tempHp, 0);
  assert.equal(result.data.vitals.hpCur, 17);
  assert.deepEqual(result.changes, ['took 8']);
});

test('damage smaller than temp HP leaves hit points alone', () => {
  const result = applyCombatEdit(sheet({ tempHp: 5 }), { hpChange: -3 });
  assert.equal(result.data.vitals.tempHp, 2);
  assert.equal(result.data.vitals.hpCur, 20);
});

test('hit points stop at 0 and healing stops at max', () => {
  assert.equal(applyCombatEdit(sheet(), { hpChange: -99 }).data.vitals.hpCur, 0);
  assert.equal(applyCombatEdit(sheet(), { hpChange: 99 }).data.vitals.hpCur, 31);
  assert.equal(applyCombatEdit(sheet(), { hpCur: 99 }).data.vitals.hpCur, 31);
});

test('only combat fields are accepted', () => {
  assert.equal(applyCombatEdit(sheet(), { ac: 20 }).ok, false);
  assert.equal(applyCombatEdit(sheet(), {}).ok, false);
  assert.equal(applyCombatEdit(sheet(), { hpChange: -1, hpCur: 3 }).ok, false);
  assert.equal(applyCombatEdit(sheet(), { hpChange: 1.5 }).ok, false);
  assert.equal(applyCombatEdit(sheet(), { tempHp: -1 }).ok, false);
  assert.equal(applyCombatEdit(sheet(), { conditions: 5 }).ok, false);
});

test('conditions are stored as plain text', () => {
  const result = applyCombatEdit(sheet(), { conditions: '<b>Poisoned</b>' });
  assert.equal(result.data.vitals.conditions, 'Poisoned');
});

test('spent slots must exist and stay within the total', () => {
  assert.deepEqual(applyCombatEdit(sheet(), { slotsUsed: { 1: 4 } }).data.slots, [{ level: 1, total: 4, used: 4 }]);
  assert.equal(applyCombatEdit(sheet(), { slotsUsed: { 1: 5 } }).ok, false);
  assert.equal(applyCombatEdit(sheet(), { slotsUsed: { 2: 1 } }).ok, false);
  const legacy = applyCombatEdit(sheet({}, { total: 2, used: 0 }), { slotsUsed: { 1: 1 } });
  assert.deepEqual(legacy.data.slots, [{ level: 1, total: 2, used: 1 }]);
});

test('feature uses merge into what was already spent', () => {
  const result = applyCombatEdit(sheet({ resourcesUsed: { Rage: 1 } }), { usesUsed: { 'Second Wind': 1 } });
  assert.deepEqual(result.data.vitals.resourcesUsed, { Rage: 1, 'Second Wind': 1 });
  assert.equal(applyCombatEdit(sheet(), { usesUsed: { Rage: 100 } }).ok, false);
});

test('free spell uses are spent by name and stay within the free count', () => {
  const stored = { ...sheet(), prepared: [{ name: 'Shield', level: 1, free: 1, freeUsed: 0 }, { name: 'Sleep', level: 1 }] };
  const result = applyCombatEdit(stored, { spellFreeUsed: { Shield: 1 } });
  assert.equal(result.ok, true);
  assert.equal(result.data.prepared[0].freeUsed, 1);
  assert.deepEqual(spellFreeUses(result.data), { Shield: 1 });
  assert.equal(applyCombatEdit(stored, { spellFreeUsed: { Shield: 2 } }).ok, false);
  assert.equal(applyCombatEdit(stored, { spellFreeUsed: { Sleep: 1 } }).ok, false);
});

test('the stored sheet is not changed in place', () => {
  const stored = sheet({ tempHp: 5 });
  applyCombatEdit(stored, { hpChange: -8 });
  assert.equal(stored.vitals.hpCur, 20);
  assert.equal(stored.vitals.tempHp, 5);
});
