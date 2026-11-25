import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCatalogToGear,
  gearCatalogFromEquipment,
  gearItemFromName,
  gearShowsQuantity,
  groupGear,
  normalizeGearList,
} from "../web/lib/gear.ts";

const catalog = gearCatalogFromEquipment([
  { kind: "weapon", name: "Dagger", category: "Simple" },
  { kind: "weapon", name: "Spear", category: "Simple" },
  { kind: "armor", name: "Leather Armor", category: "Light" },
  { kind: "armor", name: "Shield", category: "Shield" },
  { kind: "gear", name: "Arrows", category: "Ammunition" },
  { kind: "gear", name: "Rations", category: "Adventuring Gear" },
  { kind: "gear", name: "Parchment", category: "Adventuring Gear" },
  { kind: "gear", name: "Net", category: "Adventuring Gear" },
]);

test("old string gear keeps its name, and a count is read off the front", () => {
  const items = normalizeGearList([
    "Spear",
    "2 Daggers",
    "Parchment (8 sheets)",
    "50 ft rope",
    "10 days rations",
    "Arcane Focus — a shard of shadow-touched glass",
    "A book (history)",
  ]);
  assert.equal(items[0].name, "Spear");
  assert.equal(items[0].category, "weapon");
  assert.equal(items[0].qty, undefined);
  assert.equal(items[1].name, "Daggers");
  assert.equal(items[1].qty, 2);
  assert.equal(items[1].category, "weapon");
  assert.equal(items[2].name, "Parchment");
  assert.equal(items[2].qty, 8);
  assert.equal(items[3].name, "50 ft rope");
  assert.equal(items[3].qty, undefined);
  assert.equal(items[4].name, "rations");
  assert.equal(items[4].qty, 10);
  assert.equal(items[5].name, "Arcane Focus — a shard of shadow-touched glass");
  assert.equal(items[6].name, "A book (history)");
});

test("a single dagger is not a stack, arrows are, and groups follow the catalog", () => {
  const dagger = gearItemFromName("Dagger", catalog);
  assert.equal(dagger.qty, undefined);
  assert.equal(gearShowsQuantity(dagger, catalog), false);

  const arrows = gearItemFromName("Arrows", catalog);
  assert.equal(arrows.qty, 1);
  assert.equal(gearShowsQuantity(arrows, catalog), true);

  const items = applyCatalogToGear(
    ["Dagger", "2 Daggers", "Leather Armor", "Arrows", "Rope", "Net"],
    catalog,
  );
  assert.equal(items[1].name, "Dagger");
  assert.equal(items[1].qty, 2);
  assert.equal(items[5].category, "gear");

  const groups = groupGear(items);
  assert.deepEqual(
    groups.map((group) => [group.label, group.rows.map((row) => row.item.name)]),
    [
      ["Weapons", ["Dagger", "Dagger"]],
      ["Armor", ["Leather Armor"]],
      ["Other gear", ["Arrows", "Net", "Rope"]],
    ],
  );

  const filtered = groupGear(items, "arr");
  assert.equal(filtered.find((group) => group.category === "gear").rows.length, 1);
  assert.equal(filtered.find((group) => group.category === "weapon").rows.length, 0);
});

test("saved gear objects keep an equipped weapon and a moved group", () => {
  const items = normalizeGearList([
    { name: "Longsword", category: "weapon", equipped: true },
    { name: "Shield", category: "armor" },
    { name: "Moonblade", category: "weapon", equipped: true },
  ]);
  assert.equal(items[0].equipped, true);
  assert.equal(items[1].category, "armor");
  assert.equal(items[1].equipped, undefined);
  assert.equal(items[2].category, "weapon");

  const refined = applyCatalogToGear(
    [{ name: "Dagger", category: "gear" }, { name: "Moonblade", category: "weapon", equipped: true }],
    catalog,
  );
  assert.equal(refined[0].category, "gear");
  assert.equal(refined[1].category, "weapon");
  assert.equal(refined[1].equipped, true);
});
