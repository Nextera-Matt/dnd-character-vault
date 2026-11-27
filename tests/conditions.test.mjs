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
      return {
        format: "module",
        source: `export default ${readFileSync(new URL(url), "utf8")}`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const conditions = await import("../web/lib/conditions.ts");
const {
  CONDITION_NAMES,
  CONDITIONS_MAX,
  readConditions,
  removeOtherCondition,
  setExhaustionLevel,
  toggleCondition,
  writeConditions,
} = conditions;

const require = createRequire(import.meta.url);
const { mergeCharacterData, CONDITIONS_MAX: STORED_MAX } = require("../character-data.js");

function everyCondition() {
  return writeConditions(
    CONDITION_NAMES.map((name) => (name === "Exhaustion" ? { name, level: 6 } : { name })),
    [],
  );
}

test("poisoned and concentrating are read from a typed line", () => {
  const { active, other } = readConditions("poisoned, concentrating");
  assert.deepEqual(
    active.map((entry) => entry.name),
    ["Poisoned", "Concentrating"],
  );
  assert.deepEqual(other, []);
});

test("Exhaustion 3 keeps its level", () => {
  const { active, other } = readConditions("Exhaustion 3");
  assert.deepEqual(active, [{ name: "Exhaustion", level: 3 }]);
  assert.deepEqual(other, []);
});

test("toggling a condition keeps an unrecognized note", () => {
  const withNote = toggleCondition("marked by the hag", "Poisoned");
  assert.equal(withNote, "Poisoned, marked by the hag");
  assert.equal(toggleCondition(withNote, "Blinded"), "Blinded, Poisoned, marked by the hag");
  assert.equal(removeOtherCondition("Poisoned, marked by the hag", "marked by the hag"), "Poisoned");
});

test("exhaustion level stays between 1 and 6", () => {
  assert.equal(setExhaustionLevel("", 0), "Exhaustion 1");
  assert.equal(setExhaustionLevel("Exhaustion 2", 9), "Exhaustion 6");
  assert.equal(setExhaustionLevel("Poisoned", 4), "Exhaustion 4, Poisoned");
});

test("the full condition list fits in the stored limit", () => {
  const line = everyCondition();
  assert.ok(line.length > 0);
  assert.ok(line.length <= CONDITIONS_MAX);
  assert.equal(CONDITIONS_MAX, STORED_MAX);

  const saved = mergeCharacterData({ vitals: { conditions: line } }, null);
  assert.equal(saved.ok, true);
  assert.equal(saved.data.vitals.conditions, line);

  const clipped = mergeCharacterData({ vitals: { conditions: `${line}${"x".repeat(80)}` } }, null);
  assert.equal(clipped.data.vitals.conditions.length, STORED_MAX);
});
