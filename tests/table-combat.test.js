// Table combat: NPC stat blocks, NPC token HP, initiative, and targeted rolls.
// Runs the real server on its own port.
//
// Run with: node --test tests/table-combat.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./server-harness');
const { createApi } = require('./api-helpers');

const PORT = 3997;
let server;
const { newUser, call, table, characterFor, listen, flush } = createApi(() => server.base);

test.before(async () => {
  server = await startServer(PORT);
});

test.after(() => {
  if (server) server.stop();
});

const GOBLIN = {
  name: 'Goblin Warrior',
  meta: 'Small Fey (Goblinoid), Chaotic Neutral',
  ac: 15,
  hp: 10,
  initiative: 2,
  abilities: { str: 8, dex: 15, con: 10, int: 10, wis: 8, cha: 8 },
  actions: [{ name: 'Scimitar', text: 'Melee Attack Roll: +4', toHit: 4, damage: '1d6+2', damageType: 'Slashing' }],
};

async function sceneWithNpc() {
  const setup = await table();
  const scene = await call(setup.gm, 'POST', `/api/sessions/${setup.sessionId}/scenes`, { name: 'Cave' });
  assert.equal(scene.status, 200);
  const npc = await call(setup.gm, 'POST', `/api/sessions/${setup.sessionId}/npcs`, { block: GOBLIN });
  assert.equal(npc.status, 200);
  return { ...setup, sceneId: scene.body.scene.id, npcId: npc.body.npc.id };
}

async function placeToken(user, sessionId, sceneId, extra = {}) {
  const res = await call(user, 'POST', `/api/sessions/${sessionId}/tokens`, { sceneId, name: 'Token', x: 0, y: 0, ...extra });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.token;
}

// ---------- NPCs ----------

test('only GMs can read or write NPC stat blocks', async () => {
  const { gm, player, sessionId, npcId } = await sceneWithNpc();
  const outsider = await newUser('Outsider');
  assert.equal((await call(player, 'GET', `/api/sessions/${sessionId}/npcs`)).status, 403);
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/npcs`, { block: GOBLIN })).status, 403);
  assert.equal((await call(player, 'DELETE', `/api/sessions/${sessionId}/npcs/${npcId}`)).status, 403);
  assert.equal((await call(outsider, 'GET', `/api/sessions/${sessionId}/npcs`)).status, 404);
  const listed = await call(gm, 'GET', `/api/sessions/${sessionId}/npcs`);
  assert.equal(listed.body.npcs[0].block.ac, 15);
});

test('stat blocks are validated and stored as plain text', async () => {
  const { gm, sessionId } = await sceneWithNpc();
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/npcs`, { block: { ...GOBLIN, hp: 0 } })).status, 400);
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/npcs`, { block: { ...GOBLIN, name: '' } })).status, 400);
  const created = await call(gm, 'POST', `/api/sessions/${sessionId}/npcs`, {
    block: { ...GOBLIN, name: '<img src=x onerror=alert(1)>Boss', secret: 'dropped', actions: [{ name: '<b>Bite</b>', text: 'x', damage: 'rm -rf' }] },
  });
  assert.equal(created.status, 200);
  const block = created.body.npc.block;
  assert.equal(block.name, 'Boss');
  assert.equal(block.secret, undefined);
  assert.deepEqual(block.actions, [{ name: 'Bite', text: 'x' }]);
});

test('tokens placed from one stat block track HP separately', async () => {
  const { gm, sessionId, sceneId, npcId } = await sceneWithNpc();
  const first = await placeToken(gm, sessionId, sceneId, { npcId });
  const second = await placeToken(gm, sessionId, sceneId, { npcId });
  assert.equal(first.hpCur, 10);
  assert.equal(first.hpMax, 10);

  const hurt = await call(gm, 'PATCH', `/api/sessions/${sessionId}/tokens/${first.id}`, { hpChange: -7 });
  assert.equal(hurt.body.token.hpCur, 3);
  const overkill = await call(gm, 'PATCH', `/api/sessions/${sessionId}/tokens/${first.id}`, { hpChange: -50 });
  assert.equal(overkill.body.token.hpCur, 0);
  assert.equal(overkill.body.token.hpState, 'down');

  const tableView = await call(gm, 'GET', `/api/sessions/${sessionId}/table`);
  assert.equal(tableView.body.tokens.find((t) => t.id === second.id).hpCur, 10);
});

test('players see a coarse HP state for NPC tokens, never numbers or the stat block link', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const playerStream = await listen(player, sessionId);
  const token = await placeToken(gm, sessionId, sceneId, { npcId });
  await call(gm, 'PATCH', `/api/sessions/${sessionId}/tokens/${token.id}`, { hpChange: -6 });
  await flush(gm, sessionId, [playerStream]);

  const seen = playerStream.events.filter((e) => e.type === 'token' && e.token.id === token.id);
  assert.ok(seen.length >= 2);
  for (const event of seen) {
    assert.equal(event.token.hpCur, undefined);
    assert.equal(event.token.hpMax, undefined);
    assert.equal(event.token.npcId, undefined);
  }
  assert.equal(seen[seen.length - 1].token.hpState, 'bloodied');

  const playerTable = await call(player, 'GET', `/api/sessions/${sessionId}/table`);
  const listed = playerTable.body.tokens.find((t) => t.id === token.id);
  assert.equal(listed.hpCur, undefined);
  assert.equal(listed.hpState, 'bloodied');
  playerStream.close();
});

test('players cannot place NPCs or change token health', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const placed = await call(player, 'POST', `/api/sessions/${sessionId}/tokens`, { sceneId, name: 'x', x: 0, y: 0, npcId });
  assert.equal(placed.status, 403);
  const own = await placeToken(player, sessionId, sceneId);
  assert.equal((await call(player, 'PATCH', `/api/sessions/${sessionId}/tokens/${own.id}`, { hpMax: 30 })).status, 403);
  const npcToken = await placeToken(gm, sessionId, sceneId, { npcId });
  assert.equal((await call(player, 'PATCH', `/api/sessions/${sessionId}/tokens/${npcToken.id}`, { hpChange: -3 })).status, 403);
});

// ---------- Initiative ----------

test('initiative is ordered high to low and only a GM starts it or advances turns', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const hero = await placeToken(player, sessionId, sceneId, { name: 'Hero' });
  const goblin = await placeToken(gm, sessionId, sceneId, { npcId });
  const entries = [{ tokenId: hero.id, initiative: 12 }, { tokenId: goblin.id, initiative: 18 }];

  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/encounter`, { entries })).status, 403);
  const started = await call(gm, 'POST', `/api/sessions/${sessionId}/encounter`, { entries });
  assert.equal(started.status, 200);
  assert.deepEqual(started.body.encounter.entries.map((e) => e.tokenId), [goblin.id, hero.id]);
  assert.equal(started.body.encounter.activeEntryId, started.body.encounter.entries[0].id);

  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/encounter/next`)).status, 403);
  assert.equal((await call(player, 'DELETE', `/api/sessions/${sessionId}/encounter`)).status, 403);

  const second = await call(gm, 'POST', `/api/sessions/${sessionId}/encounter/next`);
  assert.equal(second.body.encounter.activeEntryId, second.body.encounter.entries[1].id);
  assert.equal(second.body.encounter.round, 1);
  const wrapped = await call(gm, 'POST', `/api/sessions/${sessionId}/encounter/next`);
  assert.equal(wrapped.body.encounter.activeEntryId, wrapped.body.encounter.entries[0].id);
  assert.equal(wrapped.body.encounter.round, 2);
});

test('a player rolls initiative for their own token only', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const hero = await placeToken(player, sessionId, sceneId, { name: 'Hero' });
  const goblin = await placeToken(gm, sessionId, sceneId, { npcId });
  const started = await call(gm, 'POST', `/api/sessions/${sessionId}/encounter`, {
    entries: [{ tokenId: hero.id, initiative: 0 }, { tokenId: goblin.id, initiative: 10 }],
  });
  const heroEntry = started.body.encounter.entries.find((e) => e.tokenId === hero.id);
  const goblinEntry = started.body.encounter.entries.find((e) => e.tokenId === goblin.id);

  const rolled = await call(player, 'PATCH', `/api/sessions/${sessionId}/encounter/entries/${heroEntry.id}`, { initiative: 17 });
  assert.equal(rolled.status, 200);
  assert.equal(rolled.body.encounter.entries[0].tokenId, hero.id);
  const meddling = await call(player, 'PATCH', `/api/sessions/${sessionId}/encounter/entries/${goblinEntry.id}`, { initiative: 1 });
  assert.equal(meddling.status, 403);
  const silly = await call(player, 'PATCH', `/api/sessions/${sessionId}/encounter/entries/${heroEntry.id}`, { initiative: 'high' });
  assert.equal(silly.status, 400);
});

test('players never see initiative entries for GM-layer tokens', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const playerStream = await listen(player, sessionId);
  const hero = await placeToken(player, sessionId, sceneId, { name: 'Hero' });
  const lurker = await placeToken(gm, sessionId, sceneId, { npcId, layer: 'gm' });
  await call(gm, 'POST', `/api/sessions/${sessionId}/encounter`, {
    entries: [{ tokenId: hero.id, initiative: 5 }, { tokenId: lurker.id, initiative: 20 }],
  });

  const playerView = await call(player, 'GET', `/api/sessions/${sessionId}/encounter`);
  assert.deepEqual(playerView.body.encounter.entries.map((e) => e.tokenId), [hero.id]);
  assert.equal(playerView.body.encounter.activeEntryId, playerView.body.encounter.entries[0].id);
  await flush(gm, sessionId, [playerStream]);
  for (const event of playerStream.events.filter((e) => e.type === 'encounter' && e.encounter)) {
    assert.ok(event.encounter.entries.every((e) => e.tokenId !== lurker.id));
  }

  await call(gm, 'PATCH', `/api/sessions/${sessionId}/tokens/${lurker.id}`, { layer: 'player' });
  const revealed = await playerStream.waitFor(
    (e) => e.type === 'encounter' && e.encounter && e.encounter.entries.some((entry) => entry.tokenId === lurker.id),
    'revealed entry',
  );
  assert.equal(revealed.encounter.entries[0].tokenId, lurker.id);
  playerStream.close();
});

test('removing a token removes its initiative entry', async () => {
  const { gm, player, sessionId, sceneId } = await sceneWithNpc();
  const hero = await placeToken(player, sessionId, sceneId, { name: 'Hero' });
  const ally = await placeToken(gm, sessionId, sceneId, { name: 'Ally' });
  await call(gm, 'POST', `/api/sessions/${sessionId}/encounter`, {
    entries: [{ tokenId: hero.id, initiative: 5 }, { tokenId: ally.id, initiative: 9 }],
  });
  await call(gm, 'DELETE', `/api/sessions/${sessionId}/tokens/${ally.id}`);
  const view = await call(gm, 'GET', `/api/sessions/${sessionId}/encounter`);
  assert.deepEqual(view.body.encounter.entries.map((e) => e.tokenId), [hero.id]);
});

// ---------- Targeted rolls ----------

test('players can only target tokens they can see, and never learn hidden targets', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const playerStream = await listen(player, sessionId);
  const visible = await placeToken(gm, sessionId, sceneId, { npcId });
  const hidden = await placeToken(gm, sessionId, sceneId, { npcId, layer: 'gm' });

  const blocked = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Longsword', total: 14, kind: 'attack', targetTokenId: hidden.id,
  });
  assert.equal(blocked.status, 400);
  const allowed = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Longsword', total: 14, kind: 'attack', targetTokenId: visible.id,
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.roll.targetTokenId, visible.id);
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'x', total: 1, kind: 'nope' })).status, 400);

  const gmRoll = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Ambush', total: 9, kind: 'damage', targetTokenId: hidden.id,
  });
  assert.equal(gmRoll.body.roll.targetTokenId, hidden.id);
  const seen = await playerStream.waitFor((e) => e.type === 'roll' && e.roll.label === 'Ambush', 'ambush roll');
  assert.equal(seen.roll.targetTokenId, null);
  const listed = await call(player, 'GET', `/api/sessions/${sessionId}/rolls`);
  assert.equal(listed.body.rolls.find((r) => r.label === 'Ambush').targetTokenId, null);
  playerStream.close();
});

test('the roller or a GM can apply damage to an NPC once', async () => {
  const { gm, player, sessionId, sceneId, npcId, inviteCode } = await sceneWithNpc();
  const wolf = await placeToken(gm, sessionId, sceneId, { npcId, name: 'Wolf' });
  assert.equal(wolf.hpCur, 10);
  const bystander = await newUser('Bystander');
  assert.equal((await call(bystander, 'POST', '/api/join-session', { inviteCode })).status, 200);
  const gmStream = await listen(gm, sessionId);

  const roll = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Scimitar damage → Wolf', detail: '1d6+2', total: 7, kind: 'damage', targetTokenId: wolf.id,
  });
  assert.equal(roll.status, 200);
  assert.equal(roll.body.roll.applied, false);
  const denied = await call(bystander, 'POST', `/api/sessions/${sessionId}/rolls/${roll.body.roll.id}/apply`);
  assert.equal(denied.status, 403);
  const untouched = (await call(gm, 'GET', `/api/sessions/${sessionId}/table`)).body.tokens.find((t) => t.id === wolf.id);
  assert.equal(untouched.hpCur, 10);

  const applied = await call(player, 'POST', `/api/sessions/${sessionId}/rolls/${roll.body.roll.id}/apply`);
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal(applied.body.token.hpCur, undefined);
  assert.equal(applied.body.token.hpState, 'bloodied');
  const gmView = (await call(gm, 'GET', `/api/sessions/${sessionId}/table`)).body.tokens.find((t) => t.id === wolf.id);
  assert.equal(gmView.hpCur, 3);
  assert.equal(gmView.hpMax, 10);
  const noticed = await gmStream.waitFor((e) => e.type === 'roll-applied' && e.rollId === roll.body.roll.id, 'roll-applied');
  assert.equal(noticed.rollId, roll.body.roll.id);
  const tokenEvent = gmStream.events.find((e) => e.type === 'token' && e.token && e.token.id === wolf.id && e.token.hpCur === 3);
  assert.ok(tokenEvent);

  const again = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls/${roll.body.roll.id}/apply`);
  assert.equal(again.status, 409);
  const still = (await call(gm, 'GET', `/api/sessions/${sessionId}/table`)).body.tokens.find((t) => t.id === wolf.id);
  assert.equal(still.hpCur, 3);
  const listed = await call(player, 'GET', `/api/sessions/${sessionId}/rolls`);
  assert.equal(listed.body.rolls.find((r) => r.id === roll.body.roll.id).applied, true);
  assert.equal((await call(player, 'PATCH', `/api/sessions/${sessionId}/tokens/${wolf.id}`, { hpChange: -1 })).status, 403);
  gmStream.close();
});

test('a GM can apply a player damage roll once, including to a character', async () => {
  const { gm, player, sessionId, sceneId, npcId } = await sceneWithNpc();
  const wolf = await placeToken(gm, sessionId, sceneId, { npcId, name: 'Wolf' });
  const character = await characterFor(player, sessionId, { ac: 16, hpCur: 20, hpMax: 24, conditions: '' });
  const hero = await placeToken(player, sessionId, sceneId, { characterId: character.id, name: 'Vessa' });

  const npcRoll = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Bow damage → Wolf', detail: '1d8', total: 4, kind: 'damage', targetTokenId: wolf.id,
  });
  const byGm = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls/${npcRoll.body.roll.id}/apply`);
  assert.equal(byGm.status, 200, JSON.stringify(byGm.body));
  assert.equal(byGm.body.token.hpCur, 6);

  const sheetRoll = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, {
    label: 'Bite damage → Vessa', detail: '1d6', total: 5, kind: 'damage', targetTokenId: hero.id,
  });
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/rolls/${sheetRoll.body.roll.id}/apply`)).status, 400);
  const toSheet = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls/${sheetRoll.body.roll.id}/apply`);
  assert.equal(toSheet.status, 200, JSON.stringify(toSheet.body));
  const sheet = await call(player, 'GET', `/api/characters/${character.id}`);
  assert.equal(sheet.body.data.vitals.hpCur, 15);
  const again = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls/${sheetRoll.body.roll.id}/apply`);
  assert.equal(again.status, 409);
  const stillSheet = await call(player, 'GET', `/api/characters/${character.id}`);
  assert.equal(stillSheet.body.data.vitals.hpCur, 15);
  const untargeted = await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'Loose', total: 3, kind: 'damage' });
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/rolls/${untargeted.body.roll.id}/apply`)).status, 400);
});

// ---------- Linked tokens ----------

test('a sheet save reaches every viewer as a character event the linked token reads', async () => {
  const { gm, player, sessionId, sceneId } = await sceneWithNpc();
  const character = await characterFor(player, sessionId, { ac: 15, hpCur: 20, hpMax: 24, conditions: '' });
  const token = await placeToken(player, sessionId, sceneId, { characterId: character.id });
  assert.equal(token.characterId, character.id);
  const gmStream = await listen(gm, sessionId);

  const saved = await call(player, 'PUT', `/api/characters/${character.id}`, {
    charName: 'Vessa',
    vitals: { ac: 15, hpCur: 9, hpMax: 24, conditions: 'Poisoned' },
  });
  assert.equal(saved.status, 200);
  const event = await gmStream.waitFor((e) => e.type === 'character' && e.character.id === character.id, 'character');
  assert.equal(event.character.hpCur, 9);
  assert.equal(event.character.conditions, 'Poisoned');
  gmStream.close();
});
