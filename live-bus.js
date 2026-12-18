// Fan-out for live table events. With REDIS_URL unset, publish stays in this
// process. With it set, other Node processes on this machine receive the same
// event and audience. This process ignores its own messages so a local socket
// is not written twice.

const crypto = require('crypto');

const CHANNEL = 'dnd:live';
const processId = crypto.randomBytes(16).toString('hex');

let commands = null;
let subscription = null;
let writeLocal = null;
let started = false;
let acceptReconnect = false;

function redisUrl() {
  const url = process.env.REDIS_URL;
  if (typeof url !== 'string') return '';
  return url.trim();
}

function redisConfigured() {
  return redisUrl() !== '';
}

function safeRedisMessage(err) {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/rediss?:\/\/\S+/gi, 'redis://[redacted]').slice(0, 300);
}

function logRedisFailure(scope, err) {
  console.error(scope, { message: safeRedisMessage(err) });
}

function audienceFrom(value) {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value.userIds)) {
    return { userIds: value.userIds.filter((id) => Number.isInteger(id)) };
  }
  if (Array.isArray(value.exceptUserIds)) {
    return { exceptUserIds: value.exceptUserIds.filter((id) => Number.isInteger(id)) };
  }
  return null;
}

// A message published by another process. Own messages are ignored.
function handleRemoteMessage(message) {
  const text = typeof message === 'string' ? message : String(message);
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (err) {
    logRedisFailure('Redis live event was not JSON', err);
    return;
  }
  if (!payload || typeof payload !== 'object') return;
  if (payload.origin === processId) return;
  if (payload.sessionId === undefined || payload.sessionId === null) return;
  if (!payload.event || typeof payload.event !== 'object' || typeof payload.event.type !== 'string') {
    console.error('Redis live event had no event type.');
    return;
  }
  if (!writeLocal) return;
  if (payload.audience == null) {
    writeLocal(String(payload.sessionId), payload.event, null);
    return;
  }
  const audience = audienceFrom(payload.audience);
  if (!audience) {
    console.error('Redis live event had an audience this process could not read.');
    return;
  }
  writeLocal(String(payload.sessionId), payload.event, audience);
}

function publishRemote(sessionId, event, audience) {
  if (!redisConfigured()) return;
  if (!commands || !commands.isOpen) {
    console.error('Redis live publish failed because the connection is not open.');
    return;
  }
  const body = JSON.stringify({
    origin: processId,
    sessionId: String(sessionId),
    event,
    audience: audience || null,
  });
  commands.publish(CHANNEL, body).catch((err) => {
    logRedisFailure('Redis live publish failed', err);
  });
}

function commandClient() {
  return commands;
}

// The first connection has to succeed. After that, a short blip can retry.
// Giving up at startup is what keeps two processes from serving different tables.
function reconnectStrategy(retries) {
  if (!acceptReconnect) return new Error('Redis is not reachable.');
  const attempt = Number.isInteger(retries) ? retries : 1;
  return Math.min(attempt * 100, 3000);
}

async function start(deliver) {
  if (started) return;
  started = true;
  writeLocal = deliver;
  if (!redisConfigured()) {
    console.log('Live updates stay in this process.');
    return;
  }

  let createClient;
  try {
    ({ createClient } = require('redis'));
  } catch (err) {
    logRedisFailure('REDIS_URL is set but the redis package is not installed', err);
    console.error('Exiting so this process does not serve a split table.');
    process.exit(1);
  }

  const socket = {
    connectTimeout: 5000,
    reconnectStrategy,
  };
  commands = createClient({ url: redisUrl(), socket });
  commands.on('error', (err) => logRedisFailure('Redis command connection error', err));

  try {
    await commands.connect();
    subscription = commands.duplicate();
    subscription.on('error', (err) => logRedisFailure('Redis subscription connection error', err));
    await subscription.connect();
    await subscription.subscribe(CHANNEL, (message) => {
      try {
        handleRemoteMessage(message);
      } catch (err) {
        logRedisFailure('Redis live event could not be delivered', err);
      }
    });
    acceptReconnect = true;
  } catch (err) {
    logRedisFailure('REDIS_URL is set but Redis could not be reached', err);
    console.error('Exiting so this process does not serve a split table.');
    process.exit(1);
  }
  console.log('Live updates fan out through Redis.');
}

module.exports = {
  start,
  publishRemote,
  handleRemoteMessage,
  commandClient,
  redisConfigured,
  logRedisFailure,
  processId,
};
