// Call membership. Memory when REDIS_URL is unset. A Redis hash
// call:{sessionId} when it is set, so two processes on this machine see
// the same peers. Per-process rate limits stay in table-routes.js.

const { commandClient, redisConfigured, logRedisFailure } = require('./live-bus');

const DELETE_PEER = `
local removed = redis.call('HDEL', KEYS[1], ARGV[1])
if redis.call('HLEN', KEYS[1]) == 0 then
  redis.call('DEL', KEYS[1])
end
return removed
`;

function peerRecord(peer) {
  const userId = Number(peer && peer.userId);
  if (!Number.isInteger(userId) || userId < 1) {
    throw new Error('Invalid call peer.');
  }
  return {
    userId,
    displayName: typeof peer.displayName === 'string' ? peer.displayName : '',
    muted: peer.muted === true,
    camera: peer.camera === true,
    musicTitle: typeof peer.musicTitle === 'string' ? peer.musicTitle : null,
  };
}

function copyPeers(room) {
  const copy = new Map();
  for (const [userId, peer] of room) copy.set(userId, peerRecord(peer));
  return copy;
}

function createMemoryRooms() {
  const rooms = new Map();
  return {
    async listPeers(sessionId) {
      const room = rooms.get(String(sessionId));
      if (!room) return new Map();
      return copyPeers(room);
    },
    async getPeer(sessionId, userId) {
      const room = rooms.get(String(sessionId));
      if (!room) return null;
      const peer = room.get(Number(userId));
      return peer ? peerRecord(peer) : null;
    },
    async hasPeer(sessionId, userId) {
      const room = rooms.get(String(sessionId));
      return !!(room && room.has(Number(userId)));
    },
    async putPeer(sessionId, peer) {
      const stored = peerRecord(peer);
      const key = String(sessionId);
      let room = rooms.get(key);
      if (!room) {
        room = new Map();
        rooms.set(key, room);
      }
      room.set(stored.userId, stored);
      return copyPeers(room);
    },
    async deletePeer(sessionId, userId) {
      const key = String(sessionId);
      const room = rooms.get(key);
      if (!room) return false;
      const removed = room.delete(Number(userId));
      if (room.size === 0) rooms.delete(key);
      return removed;
    },
  };
}

function redisKey(sessionId) {
  const id = Number(sessionId);
  if (!Number.isInteger(id) || id < 1 || id > 1_000_000_000) {
    throw new Error('Invalid call session.');
  }
  return `call:${id}`;
}

function hashEntries(raw) {
  if (!raw) return [];
  if (raw instanceof Map) return [...raw.entries()];
  if (typeof raw === 'object') return Object.entries(raw);
  return [];
}

function parseStoredPeer(field, raw) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch (err) {
    logRedisFailure('Call room peer was not JSON', err);
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const userId = Number(value.userId);
  if (!Number.isInteger(userId) || String(userId) !== String(field)) return null;
  const displayName = typeof value.displayName === 'string' ? value.displayName.slice(0, 40) : '';
  let musicTitle = null;
  if (typeof value.musicTitle === 'string') musicTitle = value.musicTitle.slice(0, 120);
  return {
    userId,
    displayName,
    muted: value.muted === true,
    camera: value.camera === true,
    musicTitle,
  };
}

function createRedisRooms(client) {
  if (!client) throw new Error('Redis is configured but the call-room connection is not open.');

  async function readRoom(sessionId) {
    let raw;
    try {
      raw = await client.hGetAll(redisKey(sessionId));
    } catch (err) {
      logRedisFailure('Call room read failed', err);
      throw new Error('Call room store failed.');
    }
    const peers = new Map();
    for (const [field, value] of hashEntries(raw)) {
      const peer = parseStoredPeer(field, value);
      if (peer) peers.set(peer.userId, peer);
    }
    return peers;
  }

  return {
    async listPeers(sessionId) {
      return readRoom(sessionId);
    },
    async getPeer(sessionId, userId) {
      const peers = await readRoom(sessionId);
      return peers.get(Number(userId)) || null;
    },
    async hasPeer(sessionId, userId) {
      const peers = await readRoom(sessionId);
      return peers.has(Number(userId));
    },
    async putPeer(sessionId, peer) {
      const stored = peerRecord(peer);
      try {
        await client.hSet(redisKey(sessionId), String(stored.userId), JSON.stringify(stored));
      } catch (err) {
        logRedisFailure('Call room write failed', err);
        throw new Error('Call room store failed.');
      }
      return readRoom(sessionId);
    },
    async deletePeer(sessionId, userId) {
      const id = Number(userId);
      if (!Number.isInteger(id)) return false;
      let removed;
      try {
        removed = await client.eval(DELETE_PEER, {
          keys: [redisKey(sessionId)],
          arguments: [String(id)],
        });
      } catch (err) {
        logRedisFailure('Call room delete failed', err);
        throw new Error('Call room store failed.');
      }
      return Number(removed) === 1;
    },
  };
}

let store = null;

function current() {
  if (store) return store;
  if (redisConfigured()) {
    const client = commandClient();
    if (!client || !client.isOpen) {
      console.error('Redis is configured but the call-room connection is not open.');
      throw new Error('Call room store failed.');
    }
    store = createRedisRooms(client);
    return store;
  }
  store = createMemoryRooms();
  return store;
}

function listPeers(sessionId) {
  return current().listPeers(sessionId);
}
function getPeer(sessionId, userId) {
  return current().getPeer(sessionId, userId);
}
function hasPeer(sessionId, userId) {
  return current().hasPeer(sessionId, userId);
}
function putPeer(sessionId, peer) {
  return current().putPeer(sessionId, peer);
}
function deletePeer(sessionId, userId) {
  return current().deletePeer(sessionId, userId);
}

module.exports = {
  listPeers,
  getPeer,
  hasPeer,
  putPeer,
  deletePeer,
  createMemoryRooms,
  createRedisRooms,
};
