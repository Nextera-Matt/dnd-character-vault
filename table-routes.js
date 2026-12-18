const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Busboy = require('busboy');
const sanitizeHtml = require('sanitize-html');
const db = require('./db');
const callRooms = require('./call-rooms');
const { hpState } = require('./npc-data');
const {
  plainText,
  CONDITIONS_MAX,
  applyCombatEdit,
  mergeCharacterData,
  parseStoredCharacter,
  spellFreeUses,
} = require('./character-data');

const UPLOAD_DIR = path.join(__dirname, 'data', 'uploads');
// Battle maps are often tens of megabytes. nginx client_max_body_size must
// sit above this, or the proxy answers with an HTML 413 before this runs.
const MAX_MAP_BYTES = 128 * 1024 * 1024;
const MAX_TOKEN_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_DRAWING_POINTS = 2000;
const MAX_SDP_LENGTH = 20000;
const SIGNAL_LIMIT = 60;
const SIGNAL_WINDOW_MS = 1000;
const COORD_MIN = -1e6;
const COORD_MAX = 1e6;
// World size of a scene with no map yet. Matches the table canvas.
const EMPTY_MAP_WIDTH = 2400;
const EMPTY_MAP_HEIGHT = 1600;
const GRID_SQUARE_DEFAULT = 70;
// Preset a GM writes for "Normal" vision. Players cannot pick a larger hole in the dark.
const PLAYER_SIGHT = { vision: 'normal', visionRadius: 12, lightBright: 0, lightDim: 0 };
const SAFE_FILENAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/;
const IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const HANDOUT_SANITIZE = {
  allowedTags: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'a'],
  allowedAttributes: { a: ['href'] },
  allowedSchemes: ['http', 'https'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
};

// Per-process on purpose. Two Node processes allow about twice as many signals per second.
const signalWindows = new Map();
let warnedTurnConfig = false;

function boundedInt(value, min, max) {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function boundedReal(value, min, max) {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function insertedId(info) {
  const id = info.lastInsertRowid;
  return typeof id === 'bigint' ? Number(id) : id;
}

function logFailure(scope, sessionId, message) {
  console.error(scope, { sessionId, message });
}

function memberSession(req, res, isMember) {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!session || !isMember(session.id, req.user.id)) {
    res.status(404).json({ error: 'Session not found.' });
    return null;
  }
  return session;
}

function requireAdmin(session, req, res, isSessionAdmin) {
  if (!isSessionAdmin(session.id, req.user.id)) {
    res.status(403).json({ error: 'Only the session admin can do that.' });
    return false;
  }
  return true;
}

function sceneInSession(sceneId, sessionId) {
  return db.prepare('SELECT * FROM scenes WHERE id = ? AND session_id = ?').get(sceneId, sessionId) || null;
}

function sceneForActor(sceneId, sessionId, isAdmin) {
  const scene = sceneInSession(sceneId, sessionId);
  if (!scene) return null;
  if (!isAdmin && scene.active !== 1) return null;
  return scene;
}

function sceneIsActive(sceneId) {
  const scene = db.prepare('SELECT active FROM scenes WHERE id = ?').get(sceneId);
  return !!(scene && scene.active === 1);
}

function parseColor(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim().toLowerCase())) return null;
  return value.trim().toLowerCase();
}

function parseFlag(value) {
  if (value === undefined) return undefined;
  if (value === true || value === 1) return 1;
  if (value === false || value === 0) return 0;
  return null;
}

function parsePointList(value, minPoints, maxPoints) {
  if (!Array.isArray(value) || value.length < minPoints || value.length > maxPoints) return null;
  const points = [];
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const x = boundedReal(pair[0], COORD_MIN, COORD_MAX);
    const y = boundedReal(pair[1], COORD_MIN, COORD_MAX);
    if (x === null || y === null) return null;
    points.push([x, y]);
  }
  return points;
}

function storedJson(raw, what, id) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('expected a JSON array');
    return parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Corrupt table geometry', { what, id, message });
    throw err;
  }
}

function sceneJson(row) {
  return {
    id: row.id,
    sessionId: row.session_id,
    name: row.name,
    sort: row.sort,
    active: row.active === 1,
    gridSize: row.grid_size,
    gridOffsetX: row.grid_offset_x,
    gridOffsetY: row.grid_offset_y,
    lighting: row.lighting,
    mapPath: row.map_path || null,
    mapMime: row.map_mime || null,
    createdAt: row.created_at,
  };
}

function sceneSummary(row) {
  return { id: row.id, name: row.name, active: row.active === 1, hasMap: !!row.map_path };
}

// GMs see an NPC's stat block link and exact HP; players only a coarse state.
function tokenJson(row, forGm) {
  const token = {
    id: row.id,
    sceneId: row.scene_id,
    characterId: row.character_id,
    ownerUserId: row.owner_user_id,
    name: row.name,
    color: row.color,
    x: row.x,
    y: row.y,
    size: row.size,
    layer: row.layer,
    vision: row.vision,
    visionRadius: row.vision_radius,
    lightBright: row.light_bright,
    lightDim: row.light_dim,
    imagePath: row.image_path || null,
    conditions: row.conditions || '',
    hpState: hpState(row.hp_cur, row.hp_max),
    createdAt: row.created_at,
  };
  if (forGm) {
    token.npcId = row.npc_id ?? null;
    token.hpCur = row.hp_cur ?? null;
    token.hpMax = row.hp_max ?? null;
  }
  return token;
}

function wallJson(row) {
  return {
    id: row.id,
    sceneId: row.scene_id,
    x1: row.x1,
    y1: row.y1,
    x2: row.x2,
    y2: row.y2,
    door: row.door === 1,
    open: row.open === 1,
  };
}

function drawingJson(row) {
  return {
    id: row.id,
    sceneId: row.scene_id,
    userId: row.user_id,
    layer: row.layer,
    color: row.color,
    width: row.width,
    points: storedJson(row.points, 'drawing', row.id),
  };
}

function fogJson(row) {
  return {
    id: row.id,
    sceneId: row.scene_id,
    polygon: storedJson(row.polygon, 'fog', row.id),
  };
}

function handoutJson(row, viewerIds) {
  const handout = {
    id: row.id,
    sessionId: row.session_id,
    title: row.title,
    body: row.body,
    audience: row.audience,
    createdAt: row.created_at,
  };
  if (viewerIds) handout.viewerIds = viewerIds;
  return handout;
}

function imageSizeFromHeader(buf) {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) };
      }
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = buf.readUInt16BE(offset + 2);
      if (length < 2) break;
      offset += 2 + length;
    }
    return null;
  }
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      return {
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
      };
    }
    if (chunk === 'VP8 ') {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L') {
      const packed = buf.readUInt32LE(21);
      return { width: (packed & 0x3fff) + 1, height: ((packed >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

function readImageSize(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(1024 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return imageSizeFromHeader(buf.subarray(0, n));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Could not read map size', { message });
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('Could not close map file', { message });
      }
    }
  }
}

function sceneCell(scene) {
  const columns = scene.grid_size > 0 ? scene.grid_size : GRID_SQUARE_DEFAULT;
  let width = EMPTY_MAP_WIDTH;
  if (scene.map_path) {
    const full = path.resolve(UPLOAD_DIR, scene.map_path);
    const relative = path.relative(UPLOAD_DIR, full);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      const size = readImageSize(full);
      if (size && size.width > 0) width = size.width;
    }
  }
  const mapWidth = width > 0 ? width : EMPTY_MAP_WIDTH;
  return mapWidth / columns;
}

// Ray against a closed wall or a shut door. Matches web/lib/vision.ts.
function wallHit(ox, oy, dx, dy, wall) {
  if (wall.door && wall.open) return null;
  const sx = wall.x2 - wall.x1;
  const sy = wall.y2 - wall.y1;
  const den = dx * sy - dy * sx;
  if (Math.abs(den) < 1e-8) return null;
  const t = ((wall.x1 - ox) * sy - (wall.y1 - oy) * sx) / den;
  const u = ((wall.x1 - ox) * dy - (wall.y1 - oy) * dx) / den;
  if (t > 0.5 && u >= 0 && u <= 1) return t;
  return null;
}

function visibilityPolygon(originX, originY, radius, walls) {
  const steps = 96;
  const points = [];
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let dist = radius;
    for (const wall of walls) {
      const hit = wallHit(originX, originY, dx, dy, wall);
      if (hit != null && hit < dist) dist = hit;
    }
    points.push([originX + dx * dist, originY + dy * dist]);
  }
  return points;
}

function pointInPolygon(x, y, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    if ((yi > y) === (yj > y)) continue;
    const xCross = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (x < xCross) inside = !inside;
  }
  return inside;
}

function sightSquares(row) {
  if (row.vision === 'none') {
    const bright = Number(row.light_bright) || 0;
    const dim = Number(row.light_dim) || 0;
    return bright || dim;
  }
  return Number(row.vision_radius) || 0;
}

// Player-layer token ids this user can see. Daylight shows all of them.
// Darkness shows their own token, fog reveals, and the sight polygon the canvas already draws.
function visibleTokenIdSet(sceneId, userId) {
  const scene = db.prepare('SELECT * FROM scenes WHERE id = ?').get(sceneId);
  const rows = db.prepare(
    "SELECT * FROM tokens WHERE scene_id = ? AND layer = 'player' ORDER BY id ASC"
  ).all(sceneId);
  if (!scene) return new Set();
  if (scene.lighting !== 'dark') return new Set(rows.map((row) => row.id));
  const viewer = Number(userId);
  const cell = sceneCell(scene);
  const walls = loadWalls(sceneId);
  const fog = loadFog(sceneId);
  const regions = [];
  for (const reveal of fog) {
    if (Array.isArray(reveal.polygon) && reveal.polygon.length >= 3) regions.push(reveal.polygon);
  }
  for (const source of rows) {
    if (Number(source.owner_user_id) !== viewer) continue;
    const squares = sightSquares(source);
    if (!(squares > 0)) continue;
    regions.push(visibilityPolygon(source.x, source.y, squares * cell, walls));
  }
  const visible = new Set();
  for (const row of rows) {
    if (Number(row.owner_user_id) === viewer) {
      visible.add(row.id);
      continue;
    }
    if (regions.some((region) => pointInPolygon(row.x, row.y, region))) visible.add(row.id);
  }
  return visible;
}

function loadTokens(sceneId, isAdmin, userId) {
  const sql = isAdmin
    ? 'SELECT * FROM tokens WHERE scene_id = ? ORDER BY id ASC'
    : "SELECT * FROM tokens WHERE scene_id = ? AND layer = 'player' ORDER BY id ASC";
  const rows = db.prepare(sql).all(sceneId);
  if (isAdmin) return rows.map((row) => tokenJson(row, true));
  const visible = visibleTokenIdSet(sceneId, userId);
  return rows.filter((row) => visible.has(row.id)).map((row) => tokenJson(row, false));
}

function loadWalls(sceneId) {
  return db.prepare('SELECT * FROM walls WHERE scene_id = ? ORDER BY id ASC').all(sceneId).map(wallJson);
}

function loadDrawings(sceneId, isAdmin) {
  const sql = isAdmin
    ? 'SELECT * FROM drawings WHERE scene_id = ? ORDER BY id ASC'
    : "SELECT * FROM drawings WHERE scene_id = ? AND layer = 'player' ORDER BY id ASC";
  return db.prepare(sql).all(sceneId).map(drawingJson);
}

function loadFog(sceneId) {
  return db.prepare('SELECT * FROM fog_reveals WHERE scene_id = ? ORDER BY id ASC').all(sceneId).map(fogJson);
}

function tokenInSession(tokenId, sessionId) {
  return db.prepare(`
    SELECT t.*, sc.session_id AS session_id_joined
    FROM tokens t JOIN scenes sc ON sc.id = t.scene_id
    WHERE t.id = ? AND sc.session_id = ?
  `).get(tokenId, sessionId) || null;
}

function wallInSession(wallId, sessionId) {
  return db.prepare(`
    SELECT w.* FROM walls w
    JOIN scenes sc ON sc.id = w.scene_id
    WHERE w.id = ? AND sc.session_id = ?
  `).get(wallId, sessionId) || null;
}

function drawingInSession(drawingId, sessionId) {
  return db.prepare(`
    SELECT d.* FROM drawings d
    JOIN scenes sc ON sc.id = d.scene_id
    WHERE d.id = ? AND sc.session_id = ?
  `).get(drawingId, sessionId) || null;
}

function fogInSession(fogId, sessionId) {
  return db.prepare(`
    SELECT f.* FROM fog_reveals f
    JOIN scenes sc ON sc.id = f.scene_id
    WHERE f.id = ? AND sc.session_id = ?
  `).get(fogId, sessionId) || null;
}

function viewersFor(handoutIds) {
  const map = new Map();
  if (handoutIds.length === 0) return map;
  const marks = handoutIds.map(() => '?').join(', ');
  const rows = db.prepare(
    `SELECT handout_id, user_id FROM handout_viewers WHERE handout_id IN (${marks}) ORDER BY user_id ASC`
  ).all(...handoutIds);
  for (const row of rows) {
    if (!map.has(row.handout_id)) map.set(row.handout_id, []);
    map.get(row.handout_id).push(row.user_id);
  }
  return map;
}

function parseViewerIds(value, sessionId, isMember) {
  if (!Array.isArray(value)) return { error: 'viewerIds must be a list of player ids.' };
  if (value.length > 100) return { error: 'Too many viewers.' };
  const ids = [];
  const seen = new Set();
  for (const raw of value) {
    const id = boundedInt(raw, 1, 1_000_000_000);
    if (id === null) return { error: 'viewerIds must be a list of player ids.' };
    if (seen.has(id)) continue;
    seen.add(id);
    if (!isMember(sessionId, id)) return { error: 'Every viewer must be a member of this session.' };
    ids.push(id);
  }
  return { ids };
}

function sanitizeHandoutBody(value) {
  if (typeof value !== 'string') return { error: 'Body must be text.' };
  const body = sanitizeHtml(value, HANDOUT_SANITIZE);
  if (body.length > 20000) return { error: 'Handout is too long.' };
  return { body };
}

function parseAudience(value, fallback) {
  if (value === undefined) return fallback;
  if (value !== 'session' && value !== 'gm' && value !== 'selected') return null;
  return value;
}

function publishHandoutChanged(publish, sessionId, handoutId) {
  publish(sessionId, { type: 'handout-changed', handoutId });
}

function detectImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function safeFilename(name) {
  if (typeof name !== 'string' || !SAFE_FILENAME.test(name)) return null;
  return name;
}

function removeUpload(filename) {
  const safe = safeFilename(filename);
  if (!safe) return;
  try {
    fs.unlinkSync(path.join(UPLOAD_DIR, safe));
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    const message = err instanceof Error ? err.message : String(err);
    console.error('Could not remove an upload', { message });
  }
}

// Deletes a file only after nothing in the database still points at it.
function releaseUpload(filename) {
  const safe = safeFilename(filename);
  if (!safe) return;
  const maps = db.prepare('SELECT COUNT(*) AS n FROM scenes WHERE map_path = ?').get(safe).n;
  const tokens = db.prepare('SELECT COUNT(*) AS n FROM tokens WHERE image_path = ?').get(safe).n;
  if (maps === 0 && tokens === 0) removeUpload(safe);
}

function removePart(filePath) {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    const message = err instanceof Error ? err.message : String(err);
    console.error('Could not remove an upload', { message });
  }
}

// Writes the image straight to disk. Holding a full battle map in memory
// doubles the cost of a large upload.
function readImageUpload(req, field, maxBytes) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, result) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(result);
    };
    let busboy;
    try {
      busboy = Busboy({
        headers: req.headers,
        limits: { files: 1, fileSize: maxBytes, fields: 5, parts: 6 },
      });
    } catch (err) {
      done(err);
      return;
    }
    let sawField = false;
    let tooBig = false;
    let tmpPath = null;
    let fileDone = Promise.resolve();
    const discard = (err) => {
      fileDone.finally(() => {
        removePart(tmpPath);
        done(err);
      });
    };
    busboy.on('file', (name, stream) => {
      if (name !== field || sawField) {
        stream.resume();
        return;
      }
      sawField = true;
      tmpPath = path.join(UPLOAD_DIR, `${crypto.randomBytes(16).toString('hex')}.part`);
      const out = fs.createWriteStream(tmpPath, { flags: 'wx' });
      fileDone = new Promise((resolveFile, rejectFile) => {
        out.on('finish', resolveFile);
        out.on('error', rejectFile);
        stream.on('error', rejectFile);
      });
      stream.on('limit', () => {
        tooBig = true;
      });
      stream.pipe(out);
    });
    busboy.on('error', (err) => discard(err));
    busboy.on('finish', () => {
      fileDone.then(() => {
        if (!sawField) return done(null, { error: 'missing' });
        if (tooBig) {
          removePart(tmpPath);
          return done(null, { error: 'too-big' });
        }
        let header;
        try {
          const fd = fs.openSync(tmpPath, 'r');
          try {
            const buf = Buffer.alloc(16);
            const n = fs.readSync(fd, buf, 0, 16, 0);
            header = buf.subarray(0, n);
          } finally {
            fs.closeSync(fd);
          }
        } catch (err) {
          removePart(tmpPath);
          return done(err);
        }
        const kind = detectImage(header);
        if (!kind) {
          removePart(tmpPath);
          return done(null, { error: 'type' });
        }
        const filename = crypto.randomBytes(16).toString('hex') + kind.ext;
        if (!safeFilename(filename)) {
          removePart(tmpPath);
          return done(new Error('Generated an unsafe upload name.'));
        }
        try {
          fs.renameSync(tmpPath, path.join(UPLOAD_DIR, filename));
        } catch (err) {
          removePart(tmpPath);
          return done(err);
        }
        done(null, { filename, mime: kind.mime });
      }).catch((err) => discard(err));
    });
    req.on('error', (err) => discard(err));
    req.pipe(busboy);
  });
}

function uploadError(result, tooBigMessage) {
  if (result.error === 'too-big') return tooBigMessage;
  if (result.error === 'type') return 'Only JPEG, PNG, and WebP images are allowed.';
  return 'Choose an image to upload.';
}

function mimeFor(filename, stored) {
  if (stored === 'image/jpeg' || stored === 'image/png' || stored === 'image/webp') return stored;
  return IMAGE_MIME[path.extname(filename)] || 'application/octet-stream';
}

function allowSignal(userId) {
  const now = Date.now();
  const recent = (signalWindows.get(userId) || []).filter((t) => now - t < SIGNAL_WINDOW_MS);
  if (recent.length >= SIGNAL_LIMIT) {
    signalWindows.set(userId, recent);
    return false;
  }
  recent.push(now);
  signalWindows.set(userId, recent);
  return true;
}

// Drops one peer and tells everyone still listening. publish is optional so a
// caller that only has the room can still forget the peer.
async function removeCallPeer(sessionId, userId, publish) {
  const removed = await callRooms.deletePeer(sessionId, userId);
  if (!removed) return false;
  const id = Number(userId);
  if (typeof publish === 'function') publish(sessionId, { type: 'call-leave', userId: id });
  return true;
}

function optionalBool(body, key) {
  if (!hasOwn(body, key) || body[key] === undefined) return { ok: true, present: false };
  if (typeof body[key] !== 'boolean') return { ok: false };
  return { ok: true, present: true, value: body[key] };
}

function optionalMusicTitle(body) {
  if (!hasOwn(body, 'musicTitle') || body.musicTitle === undefined) return { ok: true, present: false };
  if (body.musicTitle === null) return { ok: true, present: true, value: null };
  if (typeof body.musicTitle !== 'string') return { ok: false };
  const title = plainText(body.musicTitle, 120);
  return { ok: true, present: true, value: title || null };
}

function iceServersFor(userId) {
  const secret = process.env.TURN_SECRET;
  if (!secret) return [{ urls: 'stun:stun.l.google.com:19302' }];
  const host = typeof process.env.TURN_HOST === 'string' ? process.env.TURN_HOST.trim() : '';
  const turnUrl = typeof process.env.TURN_URL === 'string' ? process.env.TURN_URL.trim() : '';
  if (!host && !turnUrl) {
    if (!warnedTurnConfig) {
      warnedTurnConfig = true;
      console.error('TURN_SECRET is set but TURN_HOST and TURN_URL are empty; using public STUN.');
    }
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  }
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const username = `${expiry}:${userId}`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  let stunUrl;
  let turn;
  if (turnUrl) {
    turn = turnUrl;
    if (turnUrl.startsWith('turn:')) stunUrl = `stun:${turnUrl.slice(5)}`;
    else if (turnUrl.startsWith('turns:')) stunUrl = `stuns:${turnUrl.slice(6)}`;
    else if (host) stunUrl = host.includes(':') ? `stun:${host}` : `stun:${host}:3478`;
    else stunUrl = 'stun:stun.l.google.com:19302';
  } else {
    const hostPort = host.includes(':') ? host : `${host}:3478`;
    stunUrl = `stun:${hostPort}`;
    turn = `turn:${hostPort}`;
  }
  return [
    { urls: stunUrl },
    { urls: turn, username, credential },
  ];
}

function npcInSession(npcId, sessionId) {
  const row = db.prepare('SELECT id, data FROM npcs WHERE id = ? AND session_id = ?').get(npcId, sessionId);
  if (!row) return null;
  try {
    return { id: row.id, hp: JSON.parse(row.data).hp };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Corrupt NPC stat block', { npcId: row.id, message });
    return null;
  }
}

// GM-only token health: link a stat block, set or change instance HP, conditions.
// hpChange is signed and clamps to 0..hpMax. Returns { sets, params } or { error }.
function tokenHealthUpdate(existing, body, sessionId) {
  const sets = [];
  const params = [];
  let hpMax = existing.hp_max;
  let hpCur = existing.hp_cur;
  if (hasOwn(body, 'npcId')) {
    if (body.npcId === null) {
      sets.push('npc_id = ?');
      params.push(null);
    } else {
      const npc = npcInSession(body.npcId, sessionId);
      if (!npc) return { error: 'That NPC is not in this session.' };
      sets.push('npc_id = ?');
      params.push(npc.id);
      hpMax = npc.hp;
      hpCur = npc.hp;
    }
  }
  if (hasOwn(body, 'hpMax')) {
    if (body.hpMax === null) {
      hpMax = null;
      hpCur = null;
    } else {
      hpMax = boundedInt(body.hpMax, 1, 9999);
      if (hpMax === null) return { error: 'hpMax must be a whole number from 1 to 9999.' };
      if (hpCur === null || hpCur === undefined) hpCur = hpMax;
    }
  }
  if (hasOwn(body, 'hpCur') && hasOwn(body, 'hpChange')) return { error: 'Send hpChange or hpCur, not both.' };
  if (hasOwn(body, 'hpCur')) {
    hpCur = boundedInt(body.hpCur, 0, 9999);
    if (hpCur === null) return { error: 'hpCur must be a whole number from 0 to 9999.' };
  }
  if (hasOwn(body, 'hpChange')) {
    const change = boundedInt(body.hpChange, -9999, 9999);
    if (change === null || change === 0) return { error: 'hpChange must be a non-zero whole number.' };
    if (hpCur === null || hpCur === undefined) return { error: 'This token has no HP to change.' };
    hpCur += change;
  }
  const touched = ['npcId', 'hpMax', 'hpCur', 'hpChange'].some((key) => hasOwn(body, key));
  if (touched) {
    if ((hpCur !== null && hpCur !== undefined) && (hpMax === null || hpMax === undefined)) {
      return { error: 'Set hpMax before hpCur.' };
    }
    const clamped = hpMax === null || hpMax === undefined ? null : Math.max(0, Math.min(hpMax, hpCur));
    sets.push('hp_max = ?', 'hp_cur = ?');
    params.push(hpMax ?? null, clamped);
  }
  if (hasOwn(body, 'conditions')) {
    if (typeof body.conditions !== 'string') return { error: 'Conditions must be text.' };
    sets.push('conditions = ?');
    params.push(plainText(body.conditions, CONDITIONS_MAX));
  }
  return { sets, params };
}

function resolveLayer(value, isAdmin) {
  if (value === undefined) return { layer: 'player' };
  if (value !== 'player' && value !== 'gm') return { error: 'Layer must be player or gm.' };
  if (value === 'gm' && !isAdmin) return { layer: 'player' };
  return { layer: value };
}

function registerTableRoutes(app, deps) {
  const { requireAuth, isMember, isSessionAdmin, publish, publishToGms, publishToPlayers, plainText, publishEncounter } = deps;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  // Players only ever receive the active scene and the player layer.
  function publishOnScene(sessionId, sceneId, event, gmLayer) {
    const scene = db.prepare('SELECT active FROM scenes WHERE id = ?').get(sceneId);
    if (!gmLayer && scene && scene.active === 1) publish(sessionId, event);
    else publishToGms(sessionId, event);
  }

  function publishToken(sessionId, row) {
    publishToGms(sessionId, { type: 'token', token: tokenJson(row, true) });
    // A token moved onto the GM layer has to disappear for players who saw it.
    if (row.layer === 'gm') {
      publishToPlayers(sessionId, { type: 'token-removed', tokenId: row.id });
      return;
    }
    const scene = db.prepare('SELECT active, lighting FROM scenes WHERE id = ?').get(row.scene_id);
    if (!scene || scene.active !== 1) return;
    // Daylight shows every player token, so one event is enough.
    if (scene.lighting !== 'dark') {
      publishToPlayers(sessionId, { type: 'token', token: tokenJson(row, false) });
      return;
    }
    const rows = db.prepare(
      "SELECT * FROM tokens WHERE scene_id = ? AND layer = 'player' ORDER BY id ASC"
    ).all(row.scene_id);
    const players = db.prepare(
      "SELECT user_id FROM session_members WHERE session_id = ? AND role != 'gm'"
    ).all(sessionId);
    for (const player of players) {
      const visible = visibleTokenIdSet(row.scene_id, player.user_id);
      const deliver = (tokenRow) => {
        if (visible.has(tokenRow.id)) {
          publish(sessionId, { type: 'token', token: tokenJson(tokenRow, false) }, { userIds: [player.user_id] });
        } else {
          publish(sessionId, { type: 'token-removed', tokenId: tokenRow.id }, { userIds: [player.user_id] });
        }
      };
      deliver(row);
      // This player's own token is a light source. Moving it reveals and hides others.
      if (Number(row.owner_user_id) === Number(player.user_id)) {
        for (const other of rows) {
          if (other.id !== row.id) deliver(other);
        }
      }
    }
    if (db.prepare('SELECT 1 FROM encounters WHERE session_id = ?').get(sessionId)) {
      publishEncounter(sessionId);
    }
  }

  // Each player gets only the tokens their sight covers. Anyone who walked
  // out of that sight is removed, so a darkness overlay is not the only hiding.
  function syncPlayerVision(sessionId, sceneId) {
    const scene = db.prepare('SELECT active FROM scenes WHERE id = ?').get(sceneId);
    if (!scene || scene.active !== 1) return;
    const rows = db.prepare(
      "SELECT * FROM tokens WHERE scene_id = ? AND layer = 'player' ORDER BY id ASC"
    ).all(sceneId);
    const players = db.prepare(
      "SELECT user_id FROM session_members WHERE session_id = ? AND role != 'gm'"
    ).all(sessionId);
    for (const player of players) {
      const visible = visibleTokenIdSet(sceneId, player.user_id);
      for (const row of rows) {
        if (visible.has(row.id)) {
          publish(sessionId, { type: 'token', token: tokenJson(row, false) }, { userIds: [player.user_id] });
        } else {
          publish(sessionId, { type: 'token-removed', tokenId: row.id }, { userIds: [player.user_id] });
        }
      }
    }
    if (db.prepare('SELECT 1 FROM encounters WHERE session_id = ?').get(sessionId)) {
      publishEncounter(sessionId);
    }
  }

  function publishCombatCharacter(sessionId, characterId, data, updatedAt, ownerId) {
    const owner = db.prepare('SELECT display_name FROM users WHERE id = ?').get(ownerId);
    const vitals = data && data.vitals ? data.vitals : {};
    publish(sessionId, {
      type: 'character',
      character: {
        id: characterId,
        name: data.charName,
        updatedAt,
        ownerId,
        ownerName: owner ? owner.display_name : '',
        ac: Number.isFinite(Number(vitals.ac)) ? Number(vitals.ac) : 10,
        hpCur: Number.isFinite(Number(vitals.hpCur)) ? Number(vitals.hpCur) : 0,
        hpMax: Number.isFinite(Number(vitals.hpMax)) ? Number(vitals.hpMax) : 0,
        tempHp: Number.isFinite(Number(vitals.tempHp)) ? Math.max(0, Number(vitals.tempHp)) : 0,
        conditions: typeof vitals.conditions === 'string' ? vitals.conditions : '',
        slots: data.slots,
        resourcesUsed: vitals.resourcesUsed || {},
        spellFreeUsed: spellFreeUses(data),
      },
    });
  }

  function noteGmCombat(sessionId, userId, data, changes) {
    const vitals = data && data.vitals ? data.vitals : {};
    const temp = Number(vitals.tempHp) > 0 ? ` +${vitals.tempHp} temp` : '';
    const text = plainText(`GM: ${data.charName} ${changes.join(', ')}. HP ${vitals.hpCur}/${vitals.hpMax}${temp}`, 500);
    if (!text) return;
    const info = db.prepare(
      'INSERT INTO session_messages (session_id, user_id, body) VALUES (?, ?, ?)'
    ).run(sessionId, userId, text);
    db.prepare(`
      DELETE FROM session_messages
      WHERE session_id = ? AND id NOT IN (
        SELECT id FROM session_messages WHERE session_id = ? ORDER BY id DESC LIMIT 400
      )
    `).run(sessionId, sessionId);
    const message = db.prepare(`
      SELECT m.id, m.user_id AS userId, u.display_name AS displayName, m.body, m.created_at AS createdAt
      FROM session_messages m JOIN users u ON u.id = m.user_id
      WHERE m.id = ?
    `).get(insertedId(info));
    if (message) publish(sessionId, { type: 'chat', message });
  }

  async function pruneCallRoom(sessionId) {
    const peers = await callRooms.listPeers(sessionId);
    for (const userId of peers.keys()) {
      if (!isMember(sessionId, userId)) await removeCallPeer(sessionId, userId, publish);
    }
  }

  async function rejectUnlessMember(sessionId, userId, res) {
    const session = db.prepare('SELECT id FROM sessions WHERE id = ?').get(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return null;
    }
    if (!isMember(session.id, userId)) {
      await removeCallPeer(session.id, userId, publish);
      res.status(404).json({ error: 'Session not found.' });
      return null;
    }
    await pruneCallRoom(session.id);
    return session;
  }

  function publishScene(sessionId, scene, wasActive) {
    if (scene.active || wasActive) publish(sessionId, { type: 'scene', scene });
    else publishToGms(sessionId, { type: 'scene', scene });
  }

  app.get('/api/media/:filename', requireAuth, (req, res) => {
    const filename = safeFilename(req.params.filename);
    if (!filename) return res.status(404).json({ error: 'Not found.' });
    const full = path.resolve(UPLOAD_DIR, filename);
    const relative = path.relative(UPLOAD_DIR, full);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return res.status(404).json({ error: 'Not found.' });
    }
    const maps = db.prepare(
      'SELECT session_id AS sessionId, map_mime AS mime, active FROM scenes WHERE map_path = ?'
    ).all(filename);
    const tokens = db.prepare(`
      SELECT t.layer AS layer, sc.session_id AS sessionId
      FROM tokens t JOIN scenes sc ON sc.id = t.scene_id
      WHERE t.image_path = ?
    `).all(filename);

    let allowed = false;
    let storedMime = null;
    for (const map of maps) {
      if (!isMember(map.sessionId, req.user.id)) continue;
      if (map.active !== 1 && !isSessionAdmin(map.sessionId, req.user.id)) continue;
      allowed = true;
      storedMime = map.mime;
    }
    for (const token of tokens) {
      if (!isMember(token.sessionId, req.user.id)) continue;
      if (token.layer === 'gm' && !isSessionAdmin(token.sessionId, req.user.id)) continue;
      allowed = true;
    }
    if (!allowed) return res.status(404).json({ error: 'Not found.' });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.type(mimeFor(filename, storedMime));
    // nginx-dnd.conf.example has an internal location at this path.
    // A failed membership check already returned 404 above.
    if (process.env.MEDIA_ACCEL === '1') {
      res.setHeader('X-Accel-Redirect', `/internal-uploads/${filename}`);
      res.end();
      return;
    }
    res.sendFile(full, { dotfiles: 'deny' }, (err) => {
      if (!err) return;
      const message = err instanceof Error ? err.message : String(err);
      console.error('Media send failed', { message });
      if (!res.headersSent) res.status(404).json({ error: 'Not found.' });
    });
  });

  app.get('/api/sessions/:id/table', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const sceneRows = db.prepare(
      'SELECT * FROM scenes WHERE session_id = ? ORDER BY sort ASC, id ASC'
    ).all(session.id);
    const active = sceneRows.find((row) => row.active === 1) || null;
    // Players always get the map currently shown. A GM may open another map
    // to rename, replace, or delete it without changing what players see.
    const requested = Number(Array.isArray(req.query.scene) ? req.query.scene[0] : req.query.scene);
    const viewed = isAdmin && Number.isInteger(requested)
      ? (sceneRows.find((row) => row.id === requested) || active)
      : active;
    const contents = viewed
      ? {
          tokens: loadTokens(viewed.id, isAdmin, req.user.id),
          walls: loadWalls(viewed.id),
          drawings: loadDrawings(viewed.id, isAdmin),
          fogReveals: loadFog(viewed.id),
        }
      : { tokens: [], walls: [], drawings: [], fogReveals: [] };
    res.json({
      isAdmin,
      scenes: isAdmin ? sceneRows.map(sceneSummary) : (active ? [sceneSummary(active)] : []),
      activeScene: active ? sceneJson(active) : null,
      scene: viewed ? sceneJson(viewed) : null,
      ...contents,
    });
  });

  app.post('/api/sessions/:id/scenes', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const name = plainText(req.body && req.body.name, 80);
    if (!name) return res.status(400).json({ error: 'Name required.' });
    const create = db.transaction(() => {
      const n = db.prepare('SELECT COUNT(*) AS n FROM scenes WHERE session_id = ?').get(session.id).n;
      const info = db.prepare(
        'INSERT INTO scenes (session_id, name, sort, active) VALUES (?, ?, ?, ?)'
      ).run(session.id, name, n, n === 0 ? 1 : 0);
      return insertedId(info);
    });
    const scene = sceneJson(db.prepare('SELECT * FROM scenes WHERE id = ?').get(create()));
    publishScene(session.id, scene, false);
    res.json({ scene });
  });

  app.patch('/api/sessions/:id/scenes/:sceneId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = sceneInSession(req.params.sceneId, session.id);
    if (!existing) return res.status(404).json({ error: 'Scene not found.' });
    const body = req.body || {};
    const sets = [];
    const params = [];
    if (hasOwn(body, 'name')) {
      const name = plainText(body.name, 80);
      if (!name) return res.status(400).json({ error: 'Name required.' });
      sets.push('name = ?');
      params.push(name);
    }
    if (hasOwn(body, 'gridSize')) {
      const gridSize = boundedInt(body.gridSize, 10, 100);
      if (gridSize === null) return res.status(400).json({ error: 'gridSize must be a whole number from 10 to 100.' });
      sets.push('grid_size = ?');
      params.push(gridSize);
    }
    if (hasOwn(body, 'gridOffsetX')) {
      const gridOffsetX = boundedInt(body.gridOffsetX, -100000, 100000);
      if (gridOffsetX === null) return res.status(400).json({ error: 'gridOffsetX must be a whole number from -100000 to 100000.' });
      sets.push('grid_offset_x = ?');
      params.push(gridOffsetX);
    }
    if (hasOwn(body, 'gridOffsetY')) {
      const gridOffsetY = boundedInt(body.gridOffsetY, -100000, 100000);
      if (gridOffsetY === null) return res.status(400).json({ error: 'gridOffsetY must be a whole number from -100000 to 100000.' });
      sets.push('grid_offset_y = ?');
      params.push(gridOffsetY);
    }
    if (hasOwn(body, 'lighting')) {
      if (body.lighting !== 'day' && body.lighting !== 'dark') {
        return res.status(400).json({ error: 'Lighting must be day or dark.' });
      }
      sets.push('lighting = ?');
      params.push(body.lighting);
    }
    let activate = false;
    if (hasOwn(body, 'active')) {
      if (typeof body.active !== 'boolean') return res.status(400).json({ error: 'active must be true or false.' });
      sets.push('active = ?');
      params.push(body.active ? 1 : 0);
      activate = body.active;
    }
    if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update.' });
    const sql = `UPDATE scenes SET ${sets.join(', ')} WHERE id = ?`;
    const save = db.transaction(() => {
      if (activate) db.prepare('UPDATE scenes SET active = 0 WHERE session_id = ?').run(session.id);
      db.prepare(sql).run(...params, existing.id);
    });
    save();
    const scene = sceneJson(db.prepare('SELECT * FROM scenes WHERE id = ?').get(existing.id));
    publishScene(session.id, scene, existing.active === 1);
    if (scene.active !== (existing.active === 1) || activate) publishEncounter(session.id);
    if (hasOwn(body, 'lighting') || hasOwn(body, 'active')) syncPlayerVision(session.id, existing.id);
    res.json({ scene });
  });

  app.post('/api/sessions/:id/scenes/:sceneId/map', requireAuth, async (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) {
      req.resume();
      return;
    }
    if (!requireAdmin(session, req, res, isSessionAdmin)) {
      req.resume();
      return;
    }
    const existing = sceneInSession(req.params.sceneId, session.id);
    if (!existing) {
      req.resume();
      return res.status(404).json({ error: 'Scene not found.' });
    }
    const type = String(req.headers['content-type'] || '');
    if (!type.toLowerCase().startsWith('multipart/form-data')) {
      req.resume();
      return res.status(400).json({ error: 'Expected a multipart upload.' });
    }
    try {
      const uploaded = await readImageUpload(req, 'map', MAX_MAP_BYTES);
      if (uploaded.error) return res.status(400).json({ error: uploadError(uploaded, 'Map must be 128MB or smaller.') });
      try {
        db.prepare('UPDATE scenes SET map_path = ?, map_mime = ? WHERE id = ?').run(uploaded.filename, uploaded.mime, existing.id);
      } catch (err) {
        removeUpload(uploaded.filename);
        throw err;
      }
      if (existing.map_path && existing.map_path !== uploaded.filename) removeUpload(existing.map_path);
      const scene = sceneJson(db.prepare('SELECT * FROM scenes WHERE id = ?').get(existing.id));
      publishScene(session.id, scene, false);
      res.json({ scene });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logFailure('Map upload failed', session.id, message);
      if (!res.headersSent) res.status(500).json({ error: 'Upload failed.' });
    }
  });

  app.delete('/api/sessions/:id/scenes/:sceneId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = sceneInSession(req.params.sceneId, session.id);
    if (!existing) return res.status(404).json({ error: 'Scene not found.' });
    const tokenImages = db.prepare(
      'SELECT image_path FROM tokens WHERE scene_id = ? AND image_path IS NOT NULL'
    ).all(existing.id);
    const wasActive = existing.active === 1;
    const remove = db.transaction(() => {
      db.prepare('DELETE FROM scenes WHERE id = ?').run(existing.id);
      if (!wasActive) return null;
      const next = db.prepare(
        'SELECT * FROM scenes WHERE session_id = ? ORDER BY sort ASC, id ASC LIMIT 1'
      ).get(session.id);
      if (next) db.prepare('UPDATE scenes SET active = 1 WHERE id = ?').run(next.id);
      return next ? next.id : null;
    });
    const nextId = remove();
    if (existing.map_path) removeUpload(existing.map_path);
    for (const row of tokenImages) removeUpload(row.image_path);
    const next = nextId ? sceneJson(db.prepare('SELECT * FROM scenes WHERE id = ?').get(nextId)) : null;
    if (wasActive) publish(session.id, { type: 'scene', scene: next });
    else publishToGms(session.id, { type: 'scene', scene: next });
    publishEncounter(session.id);
    res.json({ ok: true, scene: next });
  });

  app.post('/api/sessions/:id/tokens', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const body = req.body || {};
    const scene = sceneForActor(body.sceneId, session.id, isAdmin);
    if (!scene) return res.status(404).json({ error: 'Scene not found.' });
    const name = plainText(body.name, 80);
    if (!name) return res.status(400).json({ error: 'Name required.' });
    const x = boundedReal(body.x, COORD_MIN, COORD_MAX);
    const y = boundedReal(body.y, COORD_MIN, COORD_MAX);
    if (x === null || y === null) return res.status(400).json({ error: 'x and y must be numbers.' });
    const size = hasOwn(body, 'size') ? boundedReal(body.size, 0.5, 8) : 1;
    if (size === null) return res.status(400).json({ error: 'size must be a number from 0.5 to 8.' });
    const color = parseColor(hasOwn(body, 'color') ? body.color : undefined, '#d4a054');
    if (!color) return res.status(400).json({ error: 'color must be a #rrggbb hex color.' });
    const layerResult = resolveLayer(hasOwn(body, 'layer') ? body.layer : undefined, isAdmin);
    if (layerResult.error) return res.status(400).json({ error: layerResult.error });
    let vision = PLAYER_SIGHT.vision;
    let visionRadius = PLAYER_SIGHT.visionRadius;
    let lightBright = PLAYER_SIGHT.lightBright;
    let lightDim = PLAYER_SIGHT.lightDim;
    if (isAdmin) {
      vision = hasOwn(body, 'vision') ? body.vision : 'none';
      if (vision !== 'none' && vision !== 'normal' && vision !== 'darkvision') {
        return res.status(400).json({ error: 'vision must be none, normal, or darkvision.' });
      }
      visionRadius = hasOwn(body, 'visionRadius') ? boundedReal(body.visionRadius, 0, 1000) : 0;
      lightBright = hasOwn(body, 'lightBright') ? boundedReal(body.lightBright, 0, 1000) : 0;
      lightDim = hasOwn(body, 'lightDim') ? boundedReal(body.lightDim, 0, 1000) : 0;
      if (visionRadius === null || lightBright === null || lightDim === null) {
        return res.status(400).json({ error: 'Vision and light radii must be numbers from 0 to 1000.' });
      }
    }
    let npc = null;
    if (hasOwn(body, 'npcId') && body.npcId !== null) {
      if (!isAdmin) return res.status(403).json({ error: 'Only a GM can place an NPC.' });
      npc = npcInSession(body.npcId, session.id);
      if (!npc) return res.status(400).json({ error: 'That NPC is not in this session.' });
    }
    let characterId = null;
    let ownerUserId = npc ? null : req.user.id;
    if (hasOwn(body, 'characterId') && body.characterId !== null) {
      if (npc) return res.status(400).json({ error: 'A token is a character or an NPC, not both.' });
      const character = db.prepare('SELECT id, user_id FROM characters WHERE id = ? AND session_id = ?')
        .get(body.characterId, session.id);
      if (!character) return res.status(400).json({ error: 'That character is not in this session.' });
      if (!isAdmin && character.user_id !== req.user.id) {
        return res.status(400).json({ error: 'That character is not yours in this session.' });
      }
      characterId = character.id;
      ownerUserId = character.user_id;
    }
    const info = db.prepare(`
      INSERT INTO tokens (
        scene_id, character_id, owner_user_id, name, color, x, y, size, layer, vision,
        vision_radius, light_bright, light_dim, npc_id, hp_cur, hp_max
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      scene.id, characterId, ownerUserId, name, color, x, y, size, layerResult.layer, vision,
      visionRadius, lightBright, lightDim, npc ? npc.id : null, npc ? npc.hp : null, npc ? npc.hp : null
    );
    const row = db.prepare('SELECT * FROM tokens WHERE id = ?').get(insertedId(info));
    publishToken(session.id, row);
    res.json({ token: tokenJson(row, isAdmin) });
  });

  app.patch('/api/sessions/:id/tokens/:tokenId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const existing = tokenInSession(req.params.tokenId, session.id);
    if (!existing || (!isAdmin && existing.layer === 'gm')) {
      return res.status(404).json({ error: 'Token not found.' });
    }
    const owner = existing.owner_user_id === req.user.id;
    if (!isAdmin && !owner) return res.status(403).json({ error: 'Not yours to edit.' });
    if (!isAdmin && !sceneIsActive(existing.scene_id)) {
      return res.status(403).json({ error: 'You can only move tokens on the active scene.' });
    }
    const body = req.body || {};
    const ownerFields = new Set(['x', 'y', 'size']);
    if (!isAdmin) {
      const extra = Object.keys(body).filter((key) => !ownerFields.has(key));
      if (extra.length > 0) return res.status(403).json({ error: 'Only the session admin can do that.' });
    }
    const sets = [];
    const params = [];
    if (hasOwn(body, 'x')) {
      const x = boundedReal(body.x, COORD_MIN, COORD_MAX);
      if (x === null) return res.status(400).json({ error: 'x must be a number.' });
      sets.push('x = ?');
      params.push(x);
    }
    if (hasOwn(body, 'y')) {
      const y = boundedReal(body.y, COORD_MIN, COORD_MAX);
      if (y === null) return res.status(400).json({ error: 'y must be a number.' });
      sets.push('y = ?');
      params.push(y);
    }
    if (hasOwn(body, 'size')) {
      const size = boundedReal(body.size, 0.5, 8);
      if (size === null) return res.status(400).json({ error: 'size must be a number from 0.5 to 8.' });
      sets.push('size = ?');
      params.push(size);
    }
    if (isAdmin && hasOwn(body, 'name')) {
      const name = plainText(body.name, 80);
      if (!name) return res.status(400).json({ error: 'Name required.' });
      sets.push('name = ?');
      params.push(name);
    }
    if (isAdmin && hasOwn(body, 'color')) {
      const color = parseColor(body.color, null);
      if (!color) return res.status(400).json({ error: 'color must be a #rrggbb hex color.' });
      sets.push('color = ?');
      params.push(color);
    }
    if (isAdmin && hasOwn(body, 'layer')) {
      if (body.layer !== 'player' && body.layer !== 'gm') {
        return res.status(400).json({ error: 'Layer must be player or gm.' });
      }
      sets.push('layer = ?');
      params.push(body.layer);
    }
    if (isAdmin && hasOwn(body, 'vision')) {
      if (body.vision !== 'none' && body.vision !== 'normal' && body.vision !== 'darkvision') {
        return res.status(400).json({ error: 'vision must be none, normal, or darkvision.' });
      }
      sets.push('vision = ?');
      params.push(body.vision);
    }
    if (isAdmin && hasOwn(body, 'visionRadius')) {
      const visionRadius = boundedReal(body.visionRadius, 0, 1000);
      if (visionRadius === null) return res.status(400).json({ error: 'visionRadius must be a number from 0 to 1000.' });
      sets.push('vision_radius = ?');
      params.push(visionRadius);
    }
    if (isAdmin && hasOwn(body, 'lightBright')) {
      const lightBright = boundedReal(body.lightBright, 0, 1000);
      if (lightBright === null) return res.status(400).json({ error: 'lightBright must be a number from 0 to 1000.' });
      sets.push('light_bright = ?');
      params.push(lightBright);
    }
    if (isAdmin && hasOwn(body, 'lightDim')) {
      const lightDim = boundedReal(body.lightDim, 0, 1000);
      if (lightDim === null) return res.status(400).json({ error: 'lightDim must be a number from 0 to 1000.' });
      sets.push('light_dim = ?');
      params.push(lightDim);
    }
    if (isAdmin && hasOwn(body, 'ownerUserId')) {
      if (body.ownerUserId === null) {
        sets.push('owner_user_id = ?');
        params.push(null);
      } else {
        const ownerUserId = boundedInt(body.ownerUserId, 1, 1_000_000_000);
        if (ownerUserId === null || !isMember(session.id, ownerUserId)) {
          return res.status(400).json({ error: 'That player is not in this session.' });
        }
        sets.push('owner_user_id = ?');
        params.push(ownerUserId);
      }
    }
    if (isAdmin && hasOwn(body, 'characterId')) {
      if (body.characterId === null) {
        sets.push('character_id = ?');
        params.push(null);
      } else {
        const character = db.prepare('SELECT id FROM characters WHERE id = ? AND session_id = ?')
          .get(body.characterId, session.id);
        if (!character) return res.status(400).json({ error: 'That character is not in this session.' });
        sets.push('character_id = ?');
        params.push(character.id);
      }
    }
    const health = isAdmin ? tokenHealthUpdate(existing, body, session.id) : { sets: [], params: [] };
    if (health.error) return res.status(400).json({ error: health.error });
    sets.push(...health.sets);
    params.push(...health.params);
    if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update.' });
    db.prepare(`UPDATE tokens SET ${sets.join(', ')} WHERE id = ?`).run(...params, existing.id);
    const row = db.prepare('SELECT * FROM tokens WHERE id = ?').get(existing.id);
    publishToken(session.id, row);
    if (row.layer !== existing.layer) publishEncounter(session.id);
    res.json({ token: tokenJson(row, isAdmin) });
  });

  // Subtracts a damage roll once. NPC HP is re-read inside the same transaction
  // as the applied flag. A character's HP is on their sheet; only a GM applies it,
  // and a second apply does not subtract again.
  app.post('/api/sessions/:id/rolls/:rollId/apply', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const roll = db.prepare('SELECT * FROM session_rolls WHERE id = ? AND session_id = ?').get(req.params.rollId, session.id);
    if (!roll || (roll.hidden === 1 && !isAdmin)) return res.status(404).json({ error: 'Roll not found.' });
    if (roll.kind !== 'damage' || roll.target_token_id == null || !(roll.total > 0)) {
      return res.status(400).json({ error: 'Only a targeted damage roll can be applied.' });
    }
    if (!isAdmin && roll.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the player who rolled, or a GM, can apply that damage.' });
    }
    const existing = tokenInSession(roll.target_token_id, session.id);
    if (!existing || (!isAdmin && existing.layer === 'gm')) return res.status(404).json({ error: 'Token not found.' });

    const appliedEvent = () => {
      const event = { type: 'roll-applied', rollId: roll.id };
      if (roll.hidden === 1) publishToGms(session.id, event);
      else publish(session.id, event);
    };

    if (existing.character_id != null) {
      if (!isAdmin) {
        return res.status(400).json({ error: 'That target is a character. A GM applies that damage to their sheet.' });
      }
      let saved = null;
      try {
        saved = db.transaction(() => {
          const marked = db.prepare('UPDATE session_rolls SET applied = 1 WHERE id = ? AND applied = 0').run(roll.id);
          if (marked.changes !== 1) return null;
          const character = db.prepare('SELECT id, data, user_id FROM characters WHERE id = ? AND session_id = ?')
            .get(existing.character_id, session.id);
          if (!character) {
            const missing = new Error('Character not found.');
            missing.expose = false;
            throw missing;
          }
          const stored = parseStoredCharacter(character.data, character.id);
          if (!stored) {
            const broken = new Error('Character data could not be read.');
            broken.expose = false;
            throw broken;
          }
          const edit = applyCombatEdit(stored, { hpChange: -roll.total });
          if (!edit.ok) {
            const invalid = new Error(edit.error);
            invalid.expose = true;
            throw invalid;
          }
          const merged = mergeCharacterData(edit.data, stored);
          if (!merged.ok) {
            const invalid = new Error(merged.error);
            invalid.expose = true;
            throw invalid;
          }
          db.prepare("UPDATE characters SET data = ?, updated_at = datetime('now') WHERE id = ?")
            .run(JSON.stringify(merged.data), character.id);
          return { data: merged.data, changes: edit.changes, ownerId: character.user_id, characterId: character.id };
        })();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('Could not apply damage', { rollId: roll.id, tokenId: existing.id, message });
        if (err && err.expose) return res.status(400).json({ error: message });
        return res.status(500).json({ error: 'Could not apply that damage.' });
      }
      if (!saved) return res.status(409).json({ error: 'That damage was already applied.' });
      const updated = db.prepare('SELECT updated_at FROM characters WHERE id = ?').get(saved.characterId);
      publishCombatCharacter(session.id, saved.characterId, saved.data, updated.updated_at, saved.ownerId);
      if (saved.ownerId !== req.user.id) noteGmCombat(session.id, req.user.id, saved.data, saved.changes);
      appliedEvent();
      const vitals = saved.data.vitals || {};
      res.json({
        token: tokenJson(existing, true),
        character: {
          id: saved.characterId,
          updatedAt: updated.updated_at,
          ac: Number.isFinite(Number(vitals.ac)) ? Number(vitals.ac) : 10,
          hpCur: Number.isFinite(Number(vitals.hpCur)) ? Number(vitals.hpCur) : 0,
          hpMax: Number.isFinite(Number(vitals.hpMax)) ? Number(vitals.hpMax) : 0,
          tempHp: Number.isFinite(Number(vitals.tempHp)) ? Math.max(0, Number(vitals.tempHp)) : 0,
          conditions: typeof vitals.conditions === 'string' ? vitals.conditions : '',
          slots: saved.data.slots,
          resourcesUsed: vitals.resourcesUsed || {},
          spellFreeUsed: spellFreeUses(saved.data),
        },
      });
      return;
    }

    let committed = false;
    try {
      committed = db.transaction(() => {
        const marked = db.prepare('UPDATE session_rolls SET applied = 1 WHERE id = ? AND applied = 0').run(roll.id);
        if (marked.changes !== 1) return false;
        const current = db.prepare('SELECT * FROM tokens WHERE id = ?').get(existing.id);
        if (!current) throw new Error('Token not found.');
        const health = tokenHealthUpdate(current, { hpChange: -roll.total }, session.id);
        if (health.error) {
          const invalid = new Error(health.error);
          invalid.expose = true;
          throw invalid;
        }
        if (health.sets.length === 0) {
          const invalid = new Error('Nothing to update.');
          invalid.expose = true;
          throw invalid;
        }
        db.prepare(`UPDATE tokens SET ${health.sets.join(', ')} WHERE id = ?`).run(...health.params, current.id);
        return true;
      })();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Could not apply damage', { rollId: roll.id, tokenId: existing.id, message });
      if (err && err.expose) return res.status(400).json({ error: message });
      return res.status(500).json({ error: 'Could not apply that damage.' });
    }
    if (!committed) return res.status(409).json({ error: 'That damage was already applied.' });

    const row = db.prepare('SELECT * FROM tokens WHERE id = ?').get(existing.id);
    publishToken(session.id, row);
    appliedEvent();
    res.json({ token: tokenJson(row, isAdmin) });
  });

  // A GM can set any token's picture. A player can set a picture only on a
  // token they own, and never on the GM layer.
  function tokenForImage(req, res, session) {
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const existing = tokenInSession(req.params.tokenId, session.id);
    if (!existing || (!isAdmin && existing.layer === 'gm')) {
      res.status(404).json({ error: 'Token not found.' });
      return null;
    }
    if (!isAdmin && existing.owner_user_id !== req.user.id) {
      res.status(403).json({ error: 'Not yours to edit.' });
      return null;
    }
    return { existing, isAdmin };
  }

  app.post('/api/sessions/:id/tokens/:tokenId/image', requireAuth, async (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) {
      req.resume();
      return;
    }
    const allowed = tokenForImage(req, res, session);
    if (!allowed) {
      req.resume();
      return;
    }
    const type = String(req.headers['content-type'] || '');
    if (!type.toLowerCase().startsWith('multipart/form-data')) {
      req.resume();
      return res.status(400).json({ error: 'Expected a multipart upload.' });
    }
    try {
      const uploaded = await readImageUpload(req, 'image', MAX_TOKEN_IMAGE_BYTES);
      if (uploaded.error) {
        return res.status(400).json({ error: uploadError(uploaded, 'Token image must be 8MB or smaller.') });
      }
      const previous = allowed.existing.image_path;
      try {
        db.prepare('UPDATE tokens SET image_path = ? WHERE id = ?').run(uploaded.filename, allowed.existing.id);
      } catch (err) {
        removeUpload(uploaded.filename);
        throw err;
      }
      if (previous && previous !== uploaded.filename) releaseUpload(previous);
      const row = db.prepare('SELECT * FROM tokens WHERE id = ?').get(allowed.existing.id);
      publishToken(session.id, row);
      res.json({ token: tokenJson(row, allowed.isAdmin) });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logFailure('Token image upload failed', session.id, message);
      if (!res.headersSent) res.status(500).json({ error: 'Upload failed.' });
    }
  });

  app.delete('/api/sessions/:id/tokens/:tokenId/image', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const allowed = tokenForImage(req, res, session);
    if (!allowed) return;
    const previous = allowed.existing.image_path;
    if (!previous) return res.status(400).json({ error: 'That token has no image.' });
    db.prepare('UPDATE tokens SET image_path = NULL WHERE id = ?').run(allowed.existing.id);
    releaseUpload(previous);
    const row = db.prepare('SELECT * FROM tokens WHERE id = ?').get(allowed.existing.id);
    publishToken(session.id, row);
    res.json({ token: tokenJson(row, allowed.isAdmin) });
  });

  app.delete('/api/sessions/:id/tokens/:tokenId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const existing = tokenInSession(req.params.tokenId, session.id);
    if (!existing || (!isAdmin && existing.layer === 'gm')) {
      return res.status(404).json({ error: 'Token not found.' });
    }
    if (!isAdmin && existing.owner_user_id !== req.user.id) {
      return res.status(403).json({ error: 'Not yours to delete.' });
    }
    if (!isAdmin && !sceneIsActive(existing.scene_id)) {
      return res.status(403).json({ error: 'You can only remove tokens on the active scene.' });
    }
    const previousImage = existing.image_path;
    db.prepare('DELETE FROM tokens WHERE id = ?').run(existing.id);
    if (previousImage) releaseUpload(previousImage);
    publish(session.id, { type: 'token-removed', tokenId: existing.id });
    publishEncounter(session.id);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/walls', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const body = req.body || {};
    const scene = sceneInSession(body.sceneId, session.id);
    if (!scene) return res.status(404).json({ error: 'Scene not found.' });
    const x1 = boundedReal(body.x1, COORD_MIN, COORD_MAX);
    const y1 = boundedReal(body.y1, COORD_MIN, COORD_MAX);
    const x2 = boundedReal(body.x2, COORD_MIN, COORD_MAX);
    const y2 = boundedReal(body.y2, COORD_MIN, COORD_MAX);
    if (x1 === null || y1 === null || x2 === null || y2 === null) {
      return res.status(400).json({ error: 'Wall coordinates must be numbers.' });
    }
    const door = parseFlag(hasOwn(body, 'door') ? body.door : false);
    const open = parseFlag(hasOwn(body, 'open') ? body.open : false);
    if (door === null || door === undefined || open === null || open === undefined) {
      return res.status(400).json({ error: 'door and open must be true or false.' });
    }
    const info = db.prepare(
      'INSERT INTO walls (scene_id, x1, y1, x2, y2, door, open) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(scene.id, x1, y1, x2, y2, door, open);
    const wall = wallJson(db.prepare('SELECT * FROM walls WHERE id = ?').get(insertedId(info)));
    publishOnScene(session.id, wall.sceneId, { type: 'wall', wall }, false);
    syncPlayerVision(session.id, wall.sceneId);
    res.json({ wall });
  });

  app.patch('/api/sessions/:id/walls/:wallId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = wallInSession(req.params.wallId, session.id);
    if (!existing) return res.status(404).json({ error: 'Wall not found.' });
    const body = req.body || {};
    const sets = [];
    const params = [];
    for (const key of ['x1', 'y1', 'x2', 'y2']) {
      if (!hasOwn(body, key)) continue;
      const n = boundedReal(body[key], COORD_MIN, COORD_MAX);
      if (n === null) return res.status(400).json({ error: 'Wall coordinates must be numbers.' });
      sets.push(`${key} = ?`);
      params.push(n);
    }
    if (hasOwn(body, 'open')) {
      const open = parseFlag(body.open);
      if (open === null || open === undefined) return res.status(400).json({ error: 'open must be true or false.' });
      sets.push('open = ?');
      params.push(open);
    }
    if (hasOwn(body, 'door')) {
      const door = parseFlag(body.door);
      if (door === null || door === undefined) return res.status(400).json({ error: 'door must be true or false.' });
      sets.push('door = ?');
      params.push(door);
    }
    if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update.' });
    db.prepare(`UPDATE walls SET ${sets.join(', ')} WHERE id = ?`).run(...params, existing.id);
    const wall = wallJson(db.prepare('SELECT * FROM walls WHERE id = ?').get(existing.id));
    publishOnScene(session.id, wall.sceneId, { type: 'wall', wall }, false);
    syncPlayerVision(session.id, wall.sceneId);
    res.json({ wall });
  });

  app.delete('/api/sessions/:id/walls/:wallId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = wallInSession(req.params.wallId, session.id);
    if (!existing) return res.status(404).json({ error: 'Wall not found.' });
    db.prepare('DELETE FROM walls WHERE id = ?').run(existing.id);
    publish(session.id, { type: 'wall-removed', wallId: existing.id });
    syncPlayerVision(session.id, existing.scene_id);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/drawings', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const body = req.body || {};
    const scene = sceneForActor(body.sceneId, session.id, isAdmin);
    if (!scene) return res.status(404).json({ error: 'Scene not found.' });
    const layerResult = resolveLayer(hasOwn(body, 'layer') ? body.layer : undefined, isAdmin);
    if (layerResult.error) return res.status(400).json({ error: layerResult.error });
    const color = parseColor(hasOwn(body, 'color') ? body.color : undefined, null);
    if (!color) return res.status(400).json({ error: 'color must be a #rrggbb hex color.' });
    const width = hasOwn(body, 'width') ? boundedReal(body.width, 0.5, 40) : 2;
    if (width === null) return res.status(400).json({ error: 'width must be a number from 0.5 to 40.' });
    if (!Array.isArray(body.points)) return res.status(400).json({ error: 'points must be a list of [x, y] pairs.' });
    if (body.points.length > MAX_DRAWING_POINTS) {
      return res.status(400).json({ error: 'A drawing can have at most 2000 points.' });
    }
    const points = parsePointList(body.points, 1, MAX_DRAWING_POINTS);
    if (!points) return res.status(400).json({ error: 'points must be a list of [x, y] pairs.' });
    const info = db.prepare(
      'INSERT INTO drawings (scene_id, user_id, layer, color, width, points) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(scene.id, req.user.id, layerResult.layer, color, width, JSON.stringify(points));
    const drawing = drawingJson(db.prepare('SELECT * FROM drawings WHERE id = ?').get(insertedId(info)));
    publishOnScene(session.id, drawing.sceneId, { type: 'drawing', drawing }, drawing.layer === 'gm');
    res.json({ drawing });
  });

  app.delete('/api/sessions/:id/drawings/:drawingId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const existing = drawingInSession(req.params.drawingId, session.id);
    if (!existing || (!isAdmin && existing.layer === 'gm')) {
      return res.status(404).json({ error: 'Drawing not found.' });
    }
    if (!isAdmin && existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Not yours to delete.' });
    }
    db.prepare('DELETE FROM drawings WHERE id = ?').run(existing.id);
    publish(session.id, { type: 'drawing-removed', drawingId: existing.id });
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/fog', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const body = req.body || {};
    const scene = sceneInSession(body.sceneId, session.id);
    if (!scene) return res.status(404).json({ error: 'Scene not found.' });
    if (!Array.isArray(body.polygon)) return res.status(400).json({ error: 'polygon must be a list of [x, y] pairs.' });
    if (body.polygon.length > MAX_DRAWING_POINTS) {
      return res.status(400).json({ error: 'A fog reveal can have at most 2000 points.' });
    }
    const polygon = parsePointList(body.polygon, 3, MAX_DRAWING_POINTS);
    if (!polygon) return res.status(400).json({ error: 'polygon must be at least 3 [x, y] pairs.' });
    const info = db.prepare('INSERT INTO fog_reveals (scene_id, polygon) VALUES (?, ?)').run(scene.id, JSON.stringify(polygon));
    const fog = fogJson(db.prepare('SELECT * FROM fog_reveals WHERE id = ?').get(insertedId(info)));
    publishOnScene(session.id, fog.sceneId, { type: 'fog', fog }, false);
    syncPlayerVision(session.id, fog.sceneId);
    res.json({ fog });
  });

  app.delete('/api/sessions/:id/fog/:fogId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = fogInSession(req.params.fogId, session.id);
    if (!existing) return res.status(404).json({ error: 'Fog reveal not found.' });
    db.prepare('DELETE FROM fog_reveals WHERE id = ?').run(existing.id);
    publish(session.id, { type: 'fog-removed', fogId: existing.id });
    syncPlayerVision(session.id, existing.scene_id);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/ping', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const body = req.body || {};
    const scene = sceneForActor(body.sceneId, session.id, isAdmin);
    if (!scene) return res.status(404).json({ error: 'Scene not found.' });
    const x = boundedReal(body.x, COORD_MIN, COORD_MAX);
    const y = boundedReal(body.y, COORD_MIN, COORD_MAX);
    if (x === null || y === null) return res.status(400).json({ error: 'x and y must be numbers.' });
    publishOnScene(session.id, scene.id, {
      type: 'ping',
      ping: {
        userId: req.user.id,
        displayName: req.user.display_name,
        x,
        y,
        sceneId: scene.id,
      },
    });
    res.json({ ok: true });
  });

  app.get('/api/sessions/:id/handouts', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    const isAdmin = isSessionAdmin(session.id, req.user.id);
    const rows = isAdmin
      ? db.prepare('SELECT * FROM handouts WHERE session_id = ? ORDER BY id ASC').all(session.id)
      : db.prepare(`
          SELECT * FROM handouts h
          WHERE h.session_id = ?
          AND (
            h.audience = 'session'
            OR (
              h.audience = 'selected'
              AND EXISTS (
                SELECT 1 FROM handout_viewers v
                WHERE v.handout_id = h.id AND v.user_id = ?
              )
            )
          )
          ORDER BY h.id ASC
        `).all(session.id, req.user.id);
    const viewers = isAdmin ? viewersFor(rows.map((row) => row.id)) : null;
    res.json({
      handouts: rows.map((row) => handoutJson(row, viewers ? (viewers.get(row.id) || []) : undefined)),
    });
  });

  app.post('/api/sessions/:id/handouts', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const body = req.body || {};
    const title = plainText(body.title, 120);
    if (!title) return res.status(400).json({ error: 'Title required.' });
    const cleaned = sanitizeHandoutBody(body.body);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    const audience = parseAudience(hasOwn(body, 'audience') ? body.audience : undefined, 'gm');
    if (!audience) return res.status(400).json({ error: 'audience must be session, gm, or selected.' });
    let viewerIds = [];
    if (hasOwn(body, 'viewerIds')) {
      if (audience !== 'selected') return res.status(400).json({ error: 'viewerIds only apply when audience is selected.' });
      const parsed = parseViewerIds(body.viewerIds, session.id, isMember);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      viewerIds = parsed.ids;
    }
    const create = db.transaction(() => {
      const info = db.prepare(
        'INSERT INTO handouts (session_id, title, body, audience) VALUES (?, ?, ?, ?)'
      ).run(session.id, title, cleaned.body, audience);
      const id = insertedId(info);
      if (audience === 'selected') {
        const insert = db.prepare('INSERT INTO handout_viewers (handout_id, user_id) VALUES (?, ?)');
        for (const userId of viewerIds) insert.run(id, userId);
      }
      return id;
    });
    const id = create();
    const handout = handoutJson(db.prepare('SELECT * FROM handouts WHERE id = ?').get(id), audience === 'selected' ? viewerIds : []);
    publishHandoutChanged(publish, session.id, handout.id);
    res.json({ handout });
  });

  app.patch('/api/sessions/:id/handouts/:handoutId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = db.prepare('SELECT * FROM handouts WHERE id = ? AND session_id = ?')
      .get(req.params.handoutId, session.id);
    if (!existing) return res.status(404).json({ error: 'Handout not found.' });
    const body = req.body || {};
    const sets = [];
    const params = [];
    if (hasOwn(body, 'title')) {
      const title = plainText(body.title, 120);
      if (!title) return res.status(400).json({ error: 'Title required.' });
      sets.push('title = ?');
      params.push(title);
    }
    if (hasOwn(body, 'body')) {
      const cleaned = sanitizeHandoutBody(body.body);
      if (cleaned.error) return res.status(400).json({ error: cleaned.error });
      sets.push('body = ?');
      params.push(cleaned.body);
    }
    let audience = existing.audience;
    if (hasOwn(body, 'audience')) {
      audience = parseAudience(body.audience, null);
      if (!audience) return res.status(400).json({ error: 'audience must be session, gm, or selected.' });
      sets.push('audience = ?');
      params.push(audience);
    }
    let viewerIds = null;
    if (hasOwn(body, 'viewerIds')) {
      if (audience !== 'selected') return res.status(400).json({ error: 'viewerIds only apply when audience is selected.' });
      const parsed = parseViewerIds(body.viewerIds, session.id, isMember);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      viewerIds = parsed.ids;
    }
    if (sets.length === 0 && viewerIds === null && audience === existing.audience) {
      return res.status(400).json({ error: 'Nothing to update.' });
    }
    const save = db.transaction(() => {
      if (sets.length > 0) {
        db.prepare(`UPDATE handouts SET ${sets.join(', ')} WHERE id = ?`).run(...params, existing.id);
      }
      if (audience !== 'selected') {
        db.prepare('DELETE FROM handout_viewers WHERE handout_id = ?').run(existing.id);
      } else if (viewerIds) {
        db.prepare('DELETE FROM handout_viewers WHERE handout_id = ?').run(existing.id);
        const insert = db.prepare('INSERT INTO handout_viewers (handout_id, user_id) VALUES (?, ?)');
        for (const userId of viewerIds) insert.run(existing.id, userId);
      }
    });
    save();
    const row = db.prepare('SELECT * FROM handouts WHERE id = ?').get(existing.id);
    const ids = (viewersFor([row.id]).get(row.id) || []);
    const handout = handoutJson(row, ids);
    publishHandoutChanged(publish, session.id, handout.id);
    res.json({ handout });
  });

  app.delete('/api/sessions/:id/handouts/:handoutId', requireAuth, (req, res) => {
    const session = memberSession(req, res, isMember);
    if (!session) return;
    if (!requireAdmin(session, req, res, isSessionAdmin)) return;
    const existing = db.prepare('SELECT id FROM handouts WHERE id = ? AND session_id = ?')
      .get(req.params.handoutId, session.id);
    if (!existing) return res.status(404).json({ error: 'Handout not found.' });
    db.prepare('DELETE FROM handouts WHERE id = ?').run(existing.id);
    publishHandoutChanged(publish, session.id, existing.id);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/call/join', requireAuth, async (req, res) => {
    const session = await rejectUnlessMember(req.params.id, req.user.id, res);
    if (!session) return;
    const body = req.body || {};
    const muted = optionalBool(body, 'muted');
    const camera = optionalBool(body, 'camera');
    if (!muted.ok || !camera.ok) return res.status(400).json({ error: 'muted and camera must be true or false.' });
    const previous = await callRooms.getPeer(session.id, req.user.id);
    const peer = {
      userId: req.user.id,
      displayName: req.user.display_name,
      muted: muted.present ? muted.value : (previous ? previous.muted : false),
      camera: camera.present ? camera.value : (previous ? previous.camera : false),
      musicTitle: null,
    };
    const peers = await callRooms.putPeer(session.id, peer);
    publish(session.id, { type: 'call-join', peer });
    res.json({ peers: [...peers.values()], iceServers: iceServersFor(req.user.id) });
  });

  app.post('/api/sessions/:id/call/leave', requireAuth, async (req, res) => {
    const session = db.prepare('SELECT id FROM sessions WHERE id = ?').get(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    const member = isMember(session.id, req.user.id);
    const inRoom = await callRooms.hasPeer(session.id, req.user.id);
    if (!member && !inRoom) return res.status(404).json({ error: 'Session not found.' });
    await removeCallPeer(session.id, req.user.id, publish);
    if (member) await pruneCallRoom(session.id);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/call/signal', requireAuth, async (req, res) => {
    const session = await rejectUnlessMember(req.params.id, req.user.id, res);
    if (!session) return;
    if (!allowSignal(req.user.id)) {
      logFailure('Call signal failed', session.id, 'Too many call signals.');
      return res.status(429).json({ error: 'Too many call signals. Slow down.' });
    }
    const body = req.body || {};
    const toUserId = boundedInt(body.toUserId, 1, 1_000_000_000);
    if (toUserId === null) {
      logFailure('Call signal failed', session.id, 'toUserId is required.');
      return res.status(400).json({ error: 'toUserId is required.' });
    }
    if (toUserId === req.user.id) {
      logFailure('Call signal failed', session.id, 'Cannot signal yourself.');
      return res.status(400).json({ error: 'Cannot signal yourself.' });
    }
    if (!isMember(session.id, toUserId)) {
      await removeCallPeer(session.id, toUserId, publish);
      logFailure('Call signal failed', session.id, 'Signal target is not a member.');
      return res.status(400).json({ error: 'That player is not in this session.' });
    }
    const peers = await callRooms.listPeers(session.id);
    if (!isMember(session.id, req.user.id) || !peers.has(req.user.id)) {
      await removeCallPeer(session.id, req.user.id, publish);
      logFailure('Call signal failed', session.id, 'Sender has not joined the call.');
      return res.status(400).json({ error: 'Join the call before sending a signal.' });
    }
    if (!peers.has(toUserId)) {
      logFailure('Call signal failed', session.id, 'Signal target is not in the call.');
      return res.status(400).json({ error: 'That player is not in the call.' });
    }
    let description = null;
    let sawDescription = false;
    if (hasOwn(body, 'description') && body.description !== null) {
      sawDescription = true;
      const raw = body.description;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.sdp !== 'string' || typeof raw.type !== 'string') {
        logFailure('Call signal failed', session.id, 'Invalid description.');
        return res.status(400).json({ error: 'Invalid description.' });
      }
      if (raw.sdp.length > MAX_SDP_LENGTH) {
        logFailure('Call signal failed', session.id, 'Call description is too large.');
        return res.status(400).json({ error: 'Call description is too large.' });
      }
      if (!['offer', 'answer', 'pranswer', 'rollback'].includes(raw.type)) {
        logFailure('Call signal failed', session.id, 'Invalid description type.');
        return res.status(400).json({ error: 'Invalid description.' });
      }
      description = { type: raw.type, sdp: raw.sdp };
    }
    let candidate;
    let sawCandidate = false;
    if (hasOwn(body, 'candidate')) {
      sawCandidate = true;
      if (body.candidate === null) {
        candidate = null;
      } else if (!body.candidate || typeof body.candidate !== 'object' || Array.isArray(body.candidate)) {
        logFailure('Call signal failed', session.id, 'Invalid candidate.');
        return res.status(400).json({ error: 'Invalid candidate.' });
      } else {
        const raw = body.candidate;
        if (typeof raw.candidate !== 'string' || raw.candidate.length > 2000) {
          logFailure('Call signal failed', session.id, 'Invalid candidate.');
          return res.status(400).json({ error: 'Invalid candidate.' });
        }
        if (raw.sdpMid !== undefined && raw.sdpMid !== null && typeof raw.sdpMid !== 'string') {
          logFailure('Call signal failed', session.id, 'Invalid candidate.');
          return res.status(400).json({ error: 'Invalid candidate.' });
        }
        const sdpMLineIndex = raw.sdpMLineIndex === undefined || raw.sdpMLineIndex === null
          ? null
          : boundedInt(raw.sdpMLineIndex, 0, 64);
        if (raw.sdpMLineIndex !== undefined && raw.sdpMLineIndex !== null && sdpMLineIndex === null) {
          logFailure('Call signal failed', session.id, 'Invalid candidate line index.');
          return res.status(400).json({ error: 'Invalid candidate.' });
        }
        const sdpMid = raw.sdpMid === undefined || raw.sdpMid === null ? null : plainText(raw.sdpMid, 32);
        candidate = { candidate: raw.candidate, sdpMid, sdpMLineIndex };
      }
    }
    if (!sawDescription && !sawCandidate) {
      logFailure('Call signal failed', session.id, 'description or candidate required.');
      return res.status(400).json({ error: 'description or candidate required.' });
    }
    const signal = {
      fromUserId: req.user.id,
      toUserId,
      description,
      candidate: sawCandidate ? candidate : null,
    };
    publish(session.id, { type: 'call-signal', signal }, { userIds: [toUserId] });
    res.json({ ok: true });
  });

  app.patch('/api/sessions/:id/call/state', requireAuth, async (req, res) => {
    const session = await rejectUnlessMember(req.params.id, req.user.id, res);
    if (!session) return;
    const peer = await callRooms.getPeer(session.id, req.user.id);
    if (!peer) return res.status(400).json({ error: 'Join the call first.' });
    const body = req.body || {};
    const muted = optionalBool(body, 'muted');
    const camera = optionalBool(body, 'camera');
    const musicTitle = optionalMusicTitle(body);
    if (!muted.ok || !camera.ok) return res.status(400).json({ error: 'muted and camera must be true or false.' });
    if (!musicTitle.ok) return res.status(400).json({ error: 'musicTitle must be text.' });
    if (!muted.present && !camera.present && !musicTitle.present) return res.status(400).json({ error: 'Nothing to update.' });
    if (musicTitle.present && musicTitle.value && !isSessionAdmin(session.id, req.user.id)) {
      logFailure('Call state failed', session.id, 'Only a GM can name the music.');
      return res.status(403).json({ error: 'Only the session admin can do that.' });
    }
    if (muted.present) peer.muted = muted.value;
    if (camera.present) peer.camera = camera.value;
    if (musicTitle.present) peer.musicTitle = musicTitle.value;
    await callRooms.putPeer(session.id, peer);
    publish(session.id, { type: 'call-state', peer });
    res.json({ peer });
  });
}

module.exports = { registerTableRoutes, removeCallPeer, visibleTokenIdSet };
