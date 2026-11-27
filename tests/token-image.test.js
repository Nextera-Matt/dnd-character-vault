// Token pictures: GMs set any token, players only their own.
// Runs the real server on its own port.
//
// Run with: node --test tests/token-image.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./server-harness');
const { createApi } = require('./api-helpers');

const PORT = 3996;
let server;
const { newUser, call, table } = createApi(() => server.base);

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

test.before(async () => {
  server = await startServer(PORT);
});

test.after(() => {
  if (server) server.stop();
});

async function scene() {
  const setup = await table();
  const created = await call(setup.gm, 'POST', `/api/sessions/${setup.sessionId}/scenes`, { name: 'Cave' });
  assert.equal(created.status, 200);
  return { ...setup, sceneId: created.body.scene.id };
}

async function placeToken(user, sessionId, sceneId, extra = {}) {
  const res = await call(user, 'POST', `/api/sessions/${sessionId}/tokens`, {
    sceneId,
    name: 'Token',
    x: 0,
    y: 0,
    ...extra,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.token;
}

async function upload(user, url, bytes, name, type) {
  const body = new FormData();
  body.set('image', new Blob([bytes], { type }), name);
  const res = await fetch(`${server.base}${url}`, { method: 'POST', headers: { Cookie: user.cookie }, body });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function media(user, filename) {
  return fetch(`${server.base}/api/media/${filename}`, { headers: { Cookie: user.cookie } });
}

test('a GM can set and replace an NPC token image', async () => {
  const { gm, player, sessionId, sceneId } = await scene();
  const npc = await placeToken(gm, sessionId, sceneId, { name: 'Goblin' });
  const first = await upload(gm, `/api/sessions/${sessionId}/tokens/${npc.id}/image`, PNG, 'goblin.png', 'image/png');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.match(first.body.token.imagePath, /\.png$/);

  const replaced = await upload(gm, `/api/sessions/${sessionId}/tokens/${npc.id}/image`, PNG, 'goblin2.png', 'image/png');
  assert.equal(replaced.status, 200);
  assert.notEqual(replaced.body.token.imagePath, first.body.token.imagePath);

  assert.equal((await media(gm, first.body.token.imagePath)).status, 404);
  const shown = await media(player, replaced.body.token.imagePath);
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('content-type'), 'image/png');
});

test('a player can set and remove only their own token image', async () => {
  const { gm, player, sessionId, sceneId, inviteCode } = await scene();
  const hero = await placeToken(player, sessionId, sceneId, { name: 'Hero' });
  const npc = await placeToken(gm, sessionId, sceneId, { name: 'Goblin' });
  const hidden = await placeToken(gm, sessionId, sceneId, { name: 'Lurker', layer: 'gm' });
  const other = await newUser('Other');
  assert.equal((await call(other, 'POST', '/api/join-session', { inviteCode })).status, 200);
  const ally = await placeToken(other, sessionId, sceneId, { name: 'Ally' });

  const own = await upload(player, `/api/sessions/${sessionId}/tokens/${hero.id}/image`, PNG, 'hero.png', 'image/png');
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.match(own.body.token.imagePath, /\.png$/);

  assert.equal((await upload(player, `/api/sessions/${sessionId}/tokens/${npc.id}/image`, PNG, 'nope.png', 'image/png')).status, 403);
  assert.equal((await upload(player, `/api/sessions/${sessionId}/tokens/${ally.id}/image`, PNG, 'nope.png', 'image/png')).status, 403);
  assert.equal((await upload(player, `/api/sessions/${sessionId}/tokens/${hidden.id}/image`, PNG, 'nope.png', 'image/png')).status, 404);
  assert.equal((await call(player, 'DELETE', `/api/sessions/${sessionId}/tokens/${npc.id}/image`)).status, 403);

  const cleared = await call(player, 'DELETE', `/api/sessions/${sessionId}/tokens/${hero.id}/image`);
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.token.imagePath, null);
  assert.equal((await media(player, own.body.token.imagePath)).status, 404);
});

test('a token image must be a real JPEG, PNG, or WebP, and stays inside the session', async () => {
  const { gm, sessionId, sceneId } = await scene();
  const npc = await placeToken(gm, sessionId, sceneId, { name: 'Goblin' });
  const bad = await upload(gm, `/api/sessions/${sessionId}/tokens/${npc.id}/image`, Buffer.from('GIF89a'), 'x.gif', 'image/gif');
  assert.equal(bad.status, 400);

  const uploaded = await upload(gm, `/api/sessions/${sessionId}/tokens/${npc.id}/image`, PNG, 'goblin.png', 'image/png');
  assert.equal(uploaded.status, 200);
  const outsider = await newUser('Outsider');
  assert.equal((await media(outsider, uploaded.body.token.imagePath)).status, 404);
});
