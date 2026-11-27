// SRD monster parsing, NPC stat block validation, and what players may know of NPC health.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMonster } = require('../scripts/srd-monsters');
const { sanitizeStatBlock, hpState } = require('../npc-data');

const GOBLIN_BOSS = `# Goblin Boss

_Small Fey (Goblinoid), Chaotic Neutral_

- **AC** 17
- **HP** 21 (6d6)
- **Speed** 30 ft.

|                  |   Str. |   Dex. |   Con. |   Int. |   Wis. |   Cha. |
|------------------|--------|--------|--------|--------|--------|--------|
| **Score**        |     10 |     15 |     10 |     10 |      8 |     10 |
| **Modifier**     |     +0 |     +2 |     +0 |     +0 |     -1 |     +0 |
| **Saving Throw** |     +0 |     +2 |     +0 |     +0 |     -1 |     +0 |

- **Senses** Darkvision 60 ft.; Passive Perception 9
- **CR** 1 (XP 200; PB +2)

## Actions

_**Scimitar.**_ _Melee Attack Roll:_ +4, reach 5 ft. _Hit:_ 5 (1d6 + 2) Slashing damage.

## Reactions

_**Redirect Attack.**_ _Trigger:_ A creature attacks it.
- **Note:** continues the reaction.
`;

test('an SRD monster parses into a stat block with attack rolls', () => {
  const block = parseMonster(GOBLIN_BOSS);
  assert.equal(block.name, 'Goblin Boss');
  assert.equal(block.meta, 'Small Fey (Goblinoid), Chaotic Neutral');
  assert.equal(block.ac, 17);
  assert.equal(block.hp, 21);
  assert.equal(block.hpDice, '6d6');
  assert.equal(block.abilities.dex, 15);
  assert.equal(block.darkvision, 60);
  assert.equal(block.cr, '1');
  // No Initiative line: falls back to the Dex modifier.
  assert.equal(block.initiative, 2);
  assert.deepEqual(block.actions[0], {
    name: 'Scimitar',
    text: 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.',
    toHit: 4,
    damage: '1d6+2',
    damageType: 'Slashing',
  });
  assert.match(block.reactions[0].text, /continues the reaction/);
});

test('a parsed SRD monster passes validation unchanged', () => {
  const block = parseMonster(GOBLIN_BOSS);
  const result = sanitizeStatBlock(block);
  assert.equal(result.ok, true);
  assert.deepEqual(result.block, block);
});

test('stat block validation rejects missing essentials and oversized lists', () => {
  const block = parseMonster(GOBLIN_BOSS);
  assert.equal(sanitizeStatBlock(null).ok, false);
  assert.equal(sanitizeStatBlock([]).ok, false);
  assert.equal(sanitizeStatBlock({ ...block, ac: 'high' }).ok, false);
  assert.equal(sanitizeStatBlock({ ...block, hp: 1.5 }).ok, false);
  const many = Array.from({ length: 31 }, (_, i) => ({ name: `Trait ${i}`, text: 'x' }));
  assert.equal(sanitizeStatBlock({ ...block, traits: many }).ok, false);
});

test('damage dice must look like dice', () => {
  const block = parseMonster(GOBLIN_BOSS);
  const result = sanitizeStatBlock({ ...block, actions: [{ name: 'Bite', text: 'x', damage: '1d6; DROP' }] });
  assert.deepEqual(result.block.actions, [{ name: 'Bite', text: 'x' }]);
});

test('players see unhurt, hurt, bloodied, or down, and nothing for tokens without HP', () => {
  assert.equal(hpState(10, 10), 'unhurt');
  assert.equal(hpState(6, 10), 'hurt');
  assert.equal(hpState(5, 10), 'bloodied');
  assert.equal(hpState(0, 10), 'down');
  assert.equal(hpState(null, null), null);
});
