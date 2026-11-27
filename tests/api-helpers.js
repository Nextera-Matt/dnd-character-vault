// Shared helpers for tests that drive the real server over HTTP and SSE.
const assert = require('node:assert/strict');
const { extractCookie } = require('./server-harness');

function createApi(getBase) {
  let userCount = 0;
  const baseUrl = () => getBase();

  async function newUser(label) {
    userCount += 1;
    const res = await fetch(`${baseUrl()}/api/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: `${label}${userCount}`, password: 'password123', signupCode: 'test-signup-code' }),
    });
    assert.equal(res.status, 200);
    const cookie = extractCookie(res);
    const me = await (await fetch(`${baseUrl()}/api/me`, { headers: { Cookie: cookie } })).json();
    return { cookie, id: me.user.id };
  }

  async function call(user, method, url, body, headers = {}) {
    const res = await fetch(`${baseUrl()}${url}`, {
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
    const res = await fetch(`${baseUrl()}/api/sessions/${sessionId}/events`, {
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

  return { newUser, call, table, characterFor, listen, flush };
}

module.exports = { createApi };
