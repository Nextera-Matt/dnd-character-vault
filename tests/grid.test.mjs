import test from "node:test";
import assert from "node:assert/strict";
import {
  GRID_SQUARE_DEFAULT,
  GRID_SQUARE_MAX,
  GRID_SQUARE_MIN,
  normalizeGridSize,
  readGridSize,
} from "../web/lib/table-types.ts";

test("empty or too-small square counts become the minimum playable grid", () => {
  assert.equal(normalizeGridSize(""), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize("   "), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize("0"), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize("4"), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize(9), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize(-4), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize("-4"), GRID_SQUARE_MIN);
});

test("a valid square count is kept, including the existing default", () => {
  assert.equal(GRID_SQUARE_DEFAULT, 70);
  assert.equal(normalizeGridSize("70"), 70);
  assert.equal(normalizeGridSize(70), 70);
  assert.equal(normalizeGridSize("10"), GRID_SQUARE_MIN);
  assert.equal(normalizeGridSize(100), GRID_SQUARE_MAX);
  assert.equal(normalizeGridSize("100"), 100);
});

test("nonsense square counts are rejected", () => {
  assert.equal(normalizeGridSize("nope"), null);
  assert.equal(normalizeGridSize("12.5"), null);
  assert.equal(normalizeGridSize(12.5), null);
  assert.equal(normalizeGridSize("101"), null);
  assert.equal(normalizeGridSize(1000), null);
  assert.equal(normalizeGridSize(Number.NaN), null);
});

test("the grid shown after refresh is the value the server stored", () => {
  assert.equal(readGridSize({}), GRID_SQUARE_DEFAULT);
  assert.equal(readGridSize({ gridSize: 70 }), 70);
  assert.equal(readGridSize({ gridSize: 40 }), 40);
  assert.equal(readGridSize({ grid_size: 55 }), 55);
  assert.equal(readGridSize({ gridSize: "18" }), 18);
});
