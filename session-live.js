// Open SSE listeners live in this process. publish() writes them here and,
// when REDIS_URL is set, live-bus.js forwards the same event to other processes.
// Each entry is an Express response held open as a Server-Sent Events stream,
// tagged with the signed-in user so events can be addressed to some members only.

const { publishRemote } = require('./live-bus');

const subscribers = new Map();

function subscribe(sessionId, res, userId) {
  const key = String(sessionId);
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  const entry = { res, userId: Number(userId) };
  set.add(entry);
  return () => {
    set.delete(entry);
    if (set.size === 0) subscribers.delete(key);
  };
}

// audience: omitted for everyone, { userIds } for only those members,
// or { exceptUserIds } for everyone but them.
function reaches(audience, userId) {
  if (!audience) return true;
  if (audience.userIds) return audience.userIds.includes(userId);
  if (audience.exceptUserIds) return !audience.exceptUserIds.includes(userId);
  return false;
}

function writeLocal(sessionId, event, audience) {
  const key = String(sessionId);
  const set = subscribers.get(key);
  if (!set || set.size === 0) return;
  const chunk = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const entry of [...set]) {
    if (!reaches(audience, entry.userId)) continue;
    try {
      entry.res.write(chunk);
    } catch (err) {
      console.error('Dropped a session listener after a write failure', {
        sessionId: key,
        message: err instanceof Error ? err.message : String(err),
      });
      set.delete(entry);
    }
  }
  if (set.size === 0) subscribers.delete(key);
}

function publish(sessionId, event, audience) {
  writeLocal(sessionId, event, audience);
  publishRemote(sessionId, event, audience);
}

function subscriberCount() {
  let count = 0;
  for (const set of subscribers.values()) count += set.size;
  return count;
}

// Ends a member's open streams, for when they leave or are removed.
function disconnect(sessionId, userId) {
  const key = String(sessionId);
  const set = subscribers.get(key);
  if (!set) return;
  for (const entry of [...set]) {
    if (entry.userId !== Number(userId)) continue;
    set.delete(entry);
    try {
      entry.res.end();
    } catch (err) {
      console.error('Could not close a session listener', {
        sessionId: key,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (set.size === 0) subscribers.delete(key);
}

module.exports = { subscribe, publish, disconnect, subscriberCount, writeLocal };
