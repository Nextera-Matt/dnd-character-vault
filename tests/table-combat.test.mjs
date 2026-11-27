// What tokens show and spend on the table: sheet-linked health, NPC health,
// vision from darkvision, damage dice, and casting from a token.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL || "";
    if (parent.includes("/web/lib/") && specifier.startsWith(".") && !/\.(?:[cm]?js|json|ts)$/.test(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".json")) {
      return { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { armorClass, castFromToken, damageApplyLabel, damageFormula, tokenHealth, visionFromDarkvision } = await import("../web/lib/table-combat.ts");
const { mergeSpellFreeUses, resolveCast } = await import("../web/lib/sheet.ts");
const require = createRequire(import.meta.url);
const { applyCombatEdit } = require("../character-data.js");

function token(extra = {}) {
  return {
    id: 1, sceneId: 1, characterId: null, ownerUserId: null, name: "Token", color: "#000000", x: 0, y: 0, size: 1,
    layer: "player", vision: "none", visionRadius: 0, lightBright: 0, lightDim: 0, imageUrl: null,
    conditions: "", hpState: null, npcId: null, hpCur: null, hpMax: null, ...extra,
  };
}

function member(extra = {}) {
  return { id: 7, name: "Vessa", updatedAt: "t", ownerId: 2, ownerName: "Ana", isOwner: false, ac: 15, hpCur: 20, hpMax: 24, conditions: "", ...extra };
}

test("a linked token reads HP and conditions from the latest sheet save", () => {
  const linked = token({ characterId: 7, hpState: "unhurt" });
  assert.equal(tokenHealth(linked, [member()]).label, "20/24");
  const afterSave = tokenHealth(linked, [member({ hpCur: 6, conditions: "Poisoned, Prone" })]);
  assert.equal(afterSave.label, "6/24");
  assert.equal(afterSave.fraction, 0.25);
  assert.deepEqual(afterSave.conditions, ["Poisoned", "Prone"]);
});

function roll(extra = {}) {
  return { kind: "damage", total: 7, userId: 4, applied: false, ...extra };
}

test("Apply is offered to the roller for an NPC and to a GM for any target with HP", () => {
  const npc = { name: "Wolf", characterId: null, hpMax: null };
  const known = { name: "Wolf", characterId: null, hpMax: 10 };
  const hero = { name: "Vessa", characterId: 7, hpMax: null };
  assert.equal(damageApplyLabel(roll(), npc, { isGm: false, meId: 4 }), "Apply 7 to Wolf");
  assert.equal(damageApplyLabel(roll(), npc, { isGm: false, meId: 9 }), null);
  assert.equal(damageApplyLabel(roll(), hero, { isGm: false, meId: 4 }), null);
  assert.equal(damageApplyLabel(roll({ kind: "attack" }), npc, { isGm: false, meId: 4 }), null);
  assert.equal(damageApplyLabel(roll({ total: 0 }), npc, { isGm: false, meId: 4 }), null);
  assert.equal(damageApplyLabel(roll(), known, { isGm: true, meId: 1 }), "Apply 7 to Wolf");
  assert.equal(damageApplyLabel(roll(), { name: "Pawn", characterId: null, hpMax: null }, { isGm: true, meId: 1 }), null);
  assert.equal(damageApplyLabel(roll(), hero, { isGm: true, meId: 1 }), "Apply 7 to Vessa");
  assert.equal(damageApplyLabel(roll({ applied: true }), known, { isGm: true, meId: 1 }), "Applied");
  assert.equal(damageApplyLabel(roll(), known, { isGm: true, meId: 1 }, true), "Applied");
});

test("the map paints the HP label under the token", () => {
  const source = readFileSync(new URL("../web/app/table/page.tsx", import.meta.url), "utf8");
  assert.match(source, /ctx\.fillText\(health\.label,/);
  assert.equal(tokenHealth(token({ hpCur: 4, hpMax: 11 }), []).label, "4/11");
  assert.equal(tokenHealth(token({ hpState: "bloodied" }), []).label, "bloodied");
});

test("an NPC token shows numbers to a GM and a word to players", () => {
  assert.deepEqual(tokenHealth(token({ hpCur: 3, hpMax: 12, hpState: "bloodied" }), []), { fraction: 0.25, label: "3/12", conditions: [] });
  const playerView = tokenHealth(token({ hpState: "bloodied", conditions: "Frightened" }), []);
  assert.equal(playerView.label, "bloodied");
  assert.deepEqual(playerView.conditions, ["Frightened"]);
  assert.equal(tokenHealth(token(), []).fraction, null);
});

test("darkvision in feet becomes a vision radius in 5 ft cells", () => {
  assert.deepEqual(visionFromDarkvision(60), { vision: "darkvision", visionRadius: 12 });
  assert.deepEqual(visionFromDarkvision(120), { vision: "darkvision", visionRadius: 24 });
  assert.equal(visionFromDarkvision(0).vision, "normal");
});

test("only the dice part of a damage line is rolled", () => {
  assert.equal(damageFormula("1d8+3 slashing"), "1d8+3");
  assert.equal(damageFormula("2d6 + 1d4"), "2d6+1d4");
  assert.equal(damageFormula("half on a save"), null);
  assert.equal(damageFormula(undefined), null);
});

test("NPC armor class is only known when stat blocks are passed in", () => {
  const goblin = token({ npcId: 3 });
  const npcs = [{ id: 3, name: "Goblin", block: { ac: 15 } }];
  assert.equal(armorClass(goblin, [], npcs), 15);
  assert.equal(armorClass(goblin, [], []), null);
  assert.equal(armorClass(token({ characterId: 7 }), [member()], []), 15);
});

const slots = () => [{ level: 1, total: 2, used: 1 }, { level: 2, total: 1, used: 0 }];

test("casting from a token spends the same slot as casting from the sheet", () => {
  const card = { name: "Burning Hands", tag: "Wizard", level: 1 };
  const fromToken = castFromToken(card, slots());
  assert.equal(fromToken.ok, true);
  const stored = { charName: "Vessa", vitals: { hpCur: 10, hpMax: 10 }, slots: slots(), prepared: [card] };
  const applied = applyCombatEdit(stored, fromToken.edit);
  assert.equal(applied.ok, true);
  assert.deepEqual(applied.data.slots, resolveCast(card, slots()).slots);
});

test("a free use goes before a slot, the same as on the sheet", () => {
  const card = { name: "Shield", tag: "Wizard", level: 1, free: 1, freeUsed: 0 };
  const fromToken = castFromToken(card, slots());
  assert.deepEqual(fromToken.edit, { spellFreeUsed: { Shield: 1 } });
  const stored = { charName: "Vessa", vitals: { hpCur: 10, hpMax: 10 }, slots: slots(), prepared: [card] };
  const applied = applyCombatEdit(stored, fromToken.edit);
  assert.equal(applied.data.prepared[0].freeUsed, resolveCast(card, slots()).freeUsed);
  assert.deepEqual(applied.data.slots, slots());
});

test("a cantrip spends nothing and an empty slot list is an error", () => {
  assert.deepEqual(castFromToken({ name: "Fire Bolt", tag: "", level: 0 }, slots()), { ok: true, edit: null, note: "" });
  const spent = [{ level: 1, total: 1, used: 1 }];
  assert.equal(castFromToken({ name: "Sleep", tag: "", level: 1 }, spent).ok, false);
});

test("an open sheet takes free uses spent elsewhere", () => {
  const prepared = [{ name: "Shield", free: 1, freeUsed: 0 }, { name: "Sleep" }];
  assert.deepEqual(mergeSpellFreeUses(prepared, { Shield: 1 }), [{ name: "Shield", free: 1, freeUsed: 1 }, { name: "Sleep" }]);
  assert.equal(mergeSpellFreeUses(prepared, undefined), prepared);
});
