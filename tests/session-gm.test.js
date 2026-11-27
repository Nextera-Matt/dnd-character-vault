// Sessions and GM powers: who receives which live events, GM roles,
// GM combat edits, and hidden rolls. Runs the real server on its own port.
//
// Run with: node --test tests/session-gm.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, extractCookie } = require('./server-harness');

const PORT = 3998;
let server;
let base;
let userCount = 0;

test.before(async () => {
  server = await startServer(PORT);
  base = server.base;
});

test.after(() => {
  if (server) server.stop();
});

async function newUser(label) {
  userCount += 1;
  const res = await fetch(`${base}/api/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: `${label}${userCount}`, password: 'password123', signupCode: 'test-signup-code' }),
  });
  assert.equal(res.status, 200);
  const cookie = extractCookie(res);
  const me = await (await fetch(`${base}/api/me`, { headers: { Cookie: cookie } })).json();
  return { cookie, id: me.user.id };
}

async function call(user, method, url, body, headers = {}) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: user.cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// A GM with a session and one player already in it.
async function table() {
  const gm = await newUser('Gm');
  const player = await newUser('Player');
  const created = await call(gm, 'POST', '/api/sessions', { name: 'Test table' });
  const sessionId = created.body.id;
  const joined = await call(player, 'POST', '/api/join-session', { inviteCode: created.body.inviteCode });
  assert.equal(joined.status, 200);
  return { gm, player, sessionId, inviteCode: created.body.inviteCode };
}

async function characterFor(user, sessionId, vitals, slots) {
  const created = await call(user, 'POST', '/api/characters', { sessionId });
  assert.equal(created.status, 200);
  const saved = await call(user, 'PUT', `/api/characters/${created.body.id}`, {
    charName: 'Vessa',
    vitals,
    slots: slots || [{ level: 1, total: 4, used: 0 }],
  });
  assert.equal(saved.status, 200);
  return { id: created.body.id, updatedAt: saved.body.updatedAt };
}

// Reads a session event stream into an array until closed.
async function listen(user, sessionId) {
  const controller = new AbortController();
  const events = [];
  const state = { ended: false };
  const res = await fetch(`${base}/api/sessions/${sessionId}/events`, {
    headers: { Cookie: user.cookie },
    signal: controller.signal,
  });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  (async () => {
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let split;
        while ((split = buffer.indexOf('\n\n')) !== -1) {
          const chunk = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const data = chunk.split('\n').find((line) => line.startsWith('data: '));
          if (data) events.push(JSON.parse(data.slice(6)));
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) throw err;
    } finally {
      state.ended = true;
    }
  })();
  const stream = {
    events,
    state,
    async waitFor(predicate, label, timeoutMs = 3000) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const hit = events.find(predicate);
        if (hit) return hit;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`Timed out waiting for ${label}`);
    },
    close() {
      controller.abort();
    },
  };
  await stream.waitFor((e) => e.type === 'ready', 'ready');
  return stream;
}

// Events on one stream arrive in order, so once a later public roll lands,
// anything that was going to reach this stream before it already has.
async function flush(gm, sessionId, streams) {
  const label = `marker-${Date.now()}-${Math.random()}`;
  const marker = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls`, { label, total: 1 });
  assert.equal(marker.status, 200);
  for (const stream of streams) {
    await stream.waitFor((e) => e.type === 'roll' && e.roll.label === label, label);
  }
}

// ---------- Audience ----------

test('a player stream never receives GM-layer tokens and drawings, inactive scenes, or hidden rolls', async () => {
  const { gm, player, sessionId } = await table();
  const gmStream = await listen(gm, sessionId);
  const playerStream = await listen(player, sessionId);
  try {
    const active = await call(gm, 'POST', `/api/sessions/${sessionId}/scenes`, { name: 'Tavern' });
    const prep = await call(gm, 'POST', `/api/sessions/${sessionId}/scenes`, { name: 'Secret lair' });
    assert.equal(active.body.scene.active, true);
    assert.equal(prep.body.scene.active, false);

    const hiddenToken = await call(gm, 'POST', `/api/sessions/${sessionId}/tokens`, {
      sceneId: active.body.scene.id, name: 'Assassin', x: 1, y: 1, layer: 'gm',
    });
    assert.equal(hiddenToken.status, 200);
    const lairToken = await call(gm, 'POST', `/api/sessions/${sessionId}/tokens`, {
      sceneId: prep.body.scene.id, name: 'Dragon', x: 1, y: 1,
    });
    assert.equal(lairToken.status, 200);
    const gmDrawing = await call(gm, 'POST', `/api/sessions/${sessionId}/drawings`, {
      sceneId: active.body.scene.id, layer: 'gm', color: '#ff0000', points: [[0, 0], [5, 5]],
    });
    assert.equal(gmDrawing.status, 200);
    const lairWall = await call(gm, 'POST', `/api/sessions/${sessionId}/walls`, {
      sceneId: prep.body.scene.id, x1: 0, y1: 0, x2: 10, y2: 0,
    });
    assert.equal(lairWall.status, 200);
    const secret = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'Stealth', total: 19, hidden: true });
    assert.equal(secret.status, 200);
    assert.equal(secret.body.roll.hidden, true);

    await flush(gm, sessionId, [gmStream, playerStream]);

    const leaked = playerStream.events.filter((e) =>
      (e.type === 'scene' && e.scene.id === prep.body.scene.id)
      || (e.type === 'token' && [hiddenToken.body.token.id, lairToken.body.token.id].includes(e.token.id))
      || (e.type === 'drawing' && e.drawing.id === gmDrawing.body.drawing.id)
      || (e.type === 'wall' && e.wall.id === lairWall.body.wall.id)
      || (e.type === 'roll' && e.roll.id === secret.body.roll.id));
    assert.deepEqual(leaked, []);

    assert.ok(gmStream.events.some((e) => e.type === 'scene' && e.scene.id === prep.body.scene.id));
    assert.ok(gmStream.events.some((e) => e.type === 'token' && e.token.id === hiddenToken.body.token.id));
    assert.ok(gmStream.events.some((e) => e.type === 'drawing' && e.drawing.id === gmDrawing.body.drawing.id));
    assert.ok(gmStream.events.some((e) => e.type === 'roll' && e.roll.id === secret.body.roll.id));
    assert.ok(playerStream.events.some((e) => e.type === 'scene' && e.scene.id === active.body.scene.id));
  } finally {
    gmStream.close();
    playerStream.close();
  }
});

test('moving a token to the GM layer removes it for players, and activating a scene reaches them', async () => {
  const { gm, player, sessionId } = await table();
  const first = await call(gm, 'POST', `/api/sessions/${sessionId}/scenes`, { name: 'Road' });
  const second = await call(gm, 'POST', `/api/sessions/${sessionId}/scenes`, { name: 'Cave' });
  const token = await call(gm, 'POST', `/api/sessions/${sessionId}/tokens`, {
    sceneId: first.body.scene.id, name: 'Bandit', x: 1, y: 1,
  });
  const playerStream = await listen(player, sessionId);
  try {
    const moved = await call(gm, 'PATCH', `/api/sessions/${sessionId}/tokens/${token.body.token.id}`, { layer: 'gm' });
    assert.equal(moved.status, 200);
    await playerStream.waitFor((e) => e.type === 'token-removed' && e.tokenId === token.body.token.id, 'token-removed');
    assert.equal(playerStream.events.some((e) => e.type === 'token' && e.token.id === token.body.token.id), false);

    const activated = await call(gm, 'PATCH', `/api/sessions/${sessionId}/scenes/${second.body.scene.id}`, { active: true });
    assert.equal(activated.status, 200);
    await playerStream.waitFor((e) => e.type === 'scene' && e.scene.id === second.body.scene.id && e.scene.active, 'activated scene');
  } finally {
    playerStream.close();
  }
});

test('a call signal reaches only the player it is addressed to', async () => {
  const { gm, player, sessionId, inviteCode } = await table();
  const bystander = await newUser('Bystander');
  await call(bystander, 'POST', '/api/join-session', { inviteCode });
  for (const user of [gm, player, bystander]) {
    assert.equal((await call(user, 'POST', `/api/sessions/${sessionId}/call/join`, {})).status, 200);
  }
  const playerStream = await listen(player, sessionId);
  const bystanderStream = await listen(bystander, sessionId);
  try {
    const sent = await call(gm, 'POST', `/api/sessions/${sessionId}/call/signal`, {
      toUserId: player.id,
      description: { type: 'offer', sdp: 'v=0' },
    });
    assert.equal(sent.status, 200);
    await playerStream.waitFor((e) => e.type === 'call-signal', 'signal for player');
    await flush(gm, sessionId, [bystanderStream]);
    assert.equal(bystanderStream.events.some((e) => e.type === 'call-signal'), false);
  } finally {
    playerStream.close();
    bystanderStream.close();
  }
});

// ---------- Roles ----------

test('the creator is GM; a co-GM gets GM powers; the last GM cannot be demoted', async () => {
  const { gm, player, sessionId } = await table();
  const view = await call(gm, 'GET', `/api/sessions/${sessionId}`);
  assert.equal(view.body.isAdmin, true);
  assert.deepEqual(view.body.members.map((m) => m.role), ['gm', 'player']);

  const playerView = await call(player, 'GET', `/api/sessions/${sessionId}`);
  assert.equal(playerView.body.isAdmin, false);
  assert.equal(playerView.body.inviteCode, undefined);

  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/regenerate-code`)).status, 403);
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/members/${player.id}/role`, { role: 'gm' })).status, 403);

  const demoteOnly = await call(gm, 'POST', `/api/sessions/${sessionId}/members/${gm.id}/role`, { role: 'player' });
  assert.equal(demoteOnly.status, 409);

  const promoted = await call(gm, 'POST', `/api/sessions/${sessionId}/members/${player.id}/role`, { role: 'gm' });
  assert.equal(promoted.status, 200);
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/regenerate-code`)).status, 200);
  const sessions = await call(player, 'GET', '/api/sessions');
  assert.equal(sessions.body.sessions.find((s) => s.id === sessionId).isAdmin, true);

  const selfDemote = await call(gm, 'POST', `/api/sessions/${sessionId}/members/${gm.id}/role`, { role: 'player' });
  assert.equal(selfDemote.status, 200);
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/regenerate-code`)).status, 403);

  const bad = await call(player, 'POST', `/api/sessions/${sessionId}/members/${gm.id}/role`, { role: 'owner' });
  assert.equal(bad.status, 400);
});

test('transfer hands the GM role over in one step', async () => {
  const { gm, player, sessionId } = await table();
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/transfer`, { userId: gm.id })).status, 400);
  const outsider = await newUser('Outsider');
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/transfer`, { userId: outsider.id })).status, 404);

  const moved = await call(gm, 'POST', `/api/sessions/${sessionId}/transfer`, { userId: player.id });
  assert.equal(moved.status, 200);
  const roles = Object.fromEntries(moved.body.members.map((m) => [m.id, m.role]));
  assert.equal(roles[player.id], 'gm');
  assert.equal(roles[gm.id], 'player');
  assert.equal((await call(gm, 'DELETE', `/api/sessions/${sessionId}`)).status, 403);
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/regenerate-code`)).status, 200);
});

test('a player can leave; their characters hide until they rejoin; the only GM cannot leave', async () => {
  const { gm, player, sessionId, inviteCode } = await table();
  const sheet = await characterFor(player, sessionId, { hpMax: 10, hpCur: 10 });

  const stuck = await call(gm, 'POST', `/api/sessions/${sessionId}/leave`);
  assert.equal(stuck.status, 409);

  const playerStream = await listen(player, sessionId);
  const gmStream = await listen(gm, sessionId);
  try {
    const left = await call(player, 'POST', `/api/sessions/${sessionId}/leave`);
    assert.equal(left.status, 200);
    await gmStream.waitFor((e) => e.type === 'character-removed' && e.characterId === sheet.id, 'character-removed');
    await gmStream.waitFor((e) => e.type === 'members-changed', 'members-changed');
    const start = Date.now();
    while (!playerStream.state.ended && Date.now() - start < 3000) await new Promise((r) => setTimeout(r, 20));
    assert.equal(playerStream.state.ended, true, 'the leaver stream should close');
  } finally {
    playerStream.close();
    gmStream.close();
  }

  const roster = await call(gm, 'GET', `/api/sessions/${sessionId}/characters`);
  assert.equal(roster.body.characters.some((c) => c.id === sheet.id), false);
  assert.equal((await call(gm, 'GET', `/api/characters/${sheet.id}`)).status, 404);
  assert.equal((await call(player, 'GET', `/api/sessions/${sessionId}`)).status, 404);
  const vault = await call(player, 'GET', '/api/vault');
  assert.equal(vault.body.characters.some((c) => c.id === sheet.id), false);

  await call(player, 'POST', '/api/join-session', { inviteCode });
  const back = await call(gm, 'GET', `/api/sessions/${sessionId}/characters`);
  assert.equal(back.body.characters.some((c) => c.id === sheet.id), true);
  const rejoined = await call(gm, 'GET', `/api/sessions/${sessionId}`);
  assert.equal(rejoined.body.members.find((m) => m.id === player.id).role, 'player');
});

// ---------- GM combat edits ----------

test('a GM changes only combat fields; damage hits temp HP first and the change is logged', async () => {
  const { gm, player, sessionId, inviteCode } = await table();
  const bystander = await newUser('Bystander');
  await call(bystander, 'POST', '/api/join-session', { inviteCode });
  const sheet = await characterFor(player, sessionId, { hpMax: 31, hpCur: 31, tempHp: 5, ac: 14 });
  const url = `/api/sessions/${sessionId}/characters/${sheet.id}/combat`;

  assert.equal((await call(bystander, 'PATCH', url, { hpChange: -3 }, { 'If-Match': sheet.updatedAt })).status, 403);
  assert.equal((await call(gm, 'PATCH', url, { hpChange: -3 })).status, 400);
  assert.equal((await call(gm, 'PATCH', url, { hpChange: -3 }, { 'If-Match': 'stale' })).status, 409);
  assert.equal((await call(gm, 'PATCH', url, { ac: 30 }, { 'If-Match': sheet.updatedAt })).status, 400);
  assert.equal((await call(gm, 'PATCH', url, { hpChange: -3, hpMax: 99 }, { 'If-Match': sheet.updatedAt })).status, 400);

  const hit = await call(gm, 'PATCH', url, { hpChange: -7 }, { 'If-Match': sheet.updatedAt });
  assert.equal(hit.status, 200);
  assert.equal(hit.body.tempHp, 0);
  assert.equal(hit.body.hpCur, 29);
  assert.equal(hit.body.ac, 14);

  const chat = await call(player, 'GET', `/api/sessions/${sessionId}/messages`);
  const line = chat.body.messages.at(-1);
  assert.equal(line.userId, gm.id);
  assert.match(line.body, /^GM: Vessa took 7\. HP 29\/31$/);

  const healed = await call(gm, 'PATCH', url, { hpChange: 50, conditions: 'Poisoned' }, { 'If-Match': hit.body.updatedAt });
  assert.equal(healed.status, 200);
  assert.equal(healed.body.hpCur, 31);
  assert.equal(healed.body.conditions, 'Poisoned');

  const slots = await call(gm, 'PATCH', url, { slotsUsed: { 1: 2 }, usesUsed: { Rage: 1 } }, { 'If-Match': healed.body.updatedAt });
  assert.equal(slots.status, 200);
  assert.deepEqual(slots.body.slots, [{ level: 1, total: 4, used: 2 }]);
  assert.deepEqual(slots.body.resourcesUsed, { Rage: 1 });
  assert.equal((await call(gm, 'PATCH', url, { slotsUsed: { 1: 9 } }, { 'If-Match': slots.body.updatedAt })).status, 400);
  assert.equal((await call(gm, 'PATCH', url, { slotsUsed: { 3: 1 } }, { 'If-Match': slots.body.updatedAt })).status, 400);

  const full = await call(player, 'GET', `/api/characters/${sheet.id}`);
  assert.equal(full.body.data.vitals.hpMax, 31);
  assert.equal(full.body.data.charName, 'Vessa');
});

test('an open sheet hears a GM edit with temp HP, slots, and uses, so its next save keeps them', async () => {
  const { gm, player, sessionId } = await table();
  const sheet = await characterFor(player, sessionId, { hpMax: 20, hpCur: 20, tempHp: 3 });
  const ownerStream = await listen(player, sessionId);
  try {
    const res = await call(gm, 'PATCH', `/api/sessions/${sessionId}/characters/${sheet.id}/combat`,
      { hpChange: -5, slotsUsed: { 1: 1 } }, { 'If-Match': sheet.updatedAt });
    assert.equal(res.status, 200);
    const event = await ownerStream.waitFor((e) => e.type === 'character' && e.character.id === sheet.id, 'character event');
    assert.equal(event.character.hpCur, 18);
    assert.equal(event.character.tempHp, 0);
    assert.deepEqual(event.character.slots, [{ level: 1, total: 4, used: 1 }]);
    assert.deepEqual(event.character.resourcesUsed, {});
    assert.equal(event.character.updatedAt, res.body.updatedAt);
  } finally {
    ownerStream.close();
  }
});

test('the owner can use the combat endpoint without writing a GM log line', async () => {
  const { player, sessionId } = await table();
  const sheet = await characterFor(player, sessionId, { hpMax: 12, hpCur: 12 });
  const before = await call(player, 'GET', `/api/sessions/${sessionId}/messages`);
  const res = await call(player, 'PATCH', `/api/sessions/${sessionId}/characters/${sheet.id}/combat`, { tempHp: 4 }, { 'If-Match': sheet.updatedAt });
  assert.equal(res.status, 200);
  assert.equal(res.body.tempHp, 4);
  const after = await call(player, 'GET', `/api/sessions/${sessionId}/messages`);
  assert.equal(after.body.messages.length, before.body.messages.length);
});

// ---------- Hidden rolls ----------

test('only a GM rolls in secret; players cannot list a hidden roll until a GM reveals it', async () => {
  const { gm, player, sessionId } = await table();
  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'Peek', total: 3, hidden: true })).status, 403);
  assert.equal((await call(gm, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'Odd', total: 3, hidden: 'yes' })).status, 400);

  const secret = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls`, { label: 'Perception', total: 14, hidden: true });
  const secretId = secret.body.roll.id;
  const playerList = await call(player, 'GET', `/api/sessions/${sessionId}/rolls`);
  assert.equal(playerList.body.rolls.some((r) => r.id === secretId), false);
  const gmList = await call(gm, 'GET', `/api/sessions/${sessionId}/rolls`);
  assert.equal(gmList.body.rolls.find((r) => r.id === secretId).hidden, true);

  assert.equal((await call(player, 'POST', `/api/sessions/${sessionId}/rolls/${secretId}/reveal`)).status, 403);

  const playerStream = await listen(player, sessionId);
  try {
    const revealed = await call(gm, 'POST', `/api/sessions/${sessionId}/rolls/${secretId}/reveal`);
    assert.equal(revealed.status, 200);
    const event = await playerStream.waitFor((e) => e.type === 'roll-revealed', 'roll-revealed');
    assert.equal(event.roll.id, secretId);
    assert.equal(event.roll.hidden, false);
  } finally {
    playerStream.close();
  }
  const after = await call(player, 'GET', `/api/sessions/${sessionId}/rolls`);
  assert.equal(after.body.rolls.find((r) => r.id === secretId).total, 14);
});
