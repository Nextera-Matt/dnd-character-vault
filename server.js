require('dotenv').config();
const { monitorEventLoopDelay } = require('perf_hooks');
const express = require('express');
const cookieSession = require('cookie-session');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const path = require('path');
const db = require('./db');
const defaultTemplate = require('./default-template');
const { mergeCharacterData, applyCombatEdit, spellFreeUses, parseStoredCharacter, plainText, CONDITIONS_MAX } = require('./character-data');
const { subscribe, publish, disconnect, subscriberCount, writeLocal } = require('./session-live');
const { start: startLiveBus } = require('./live-bus');
const { registerTableRoutes, removeCallPeer } = require('./table-routes');
const { registerNpcRoutes } = require('./npc-routes');
const { registerEncounterRoutes } = require('./encounter-routes');

const app = express();
// nginx on this box connects from 127.0.0.1 and sets X-Forwarded-For.
// Trust only a loopback proxy, so a client that connects straight to this
// port cannot rotate req.ip (and the auth limiter) with a new X-Forwarded-For.
// A proxy that is not on loopback is not trusted; the shipped nginx config
// proxies to 127.0.0.1.
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;
const SIGNUP_CODE = process.env.SIGNUP_CODE;
// Note: SITE_ADMIN_NAME still exists as an env var, but only db.js reads it
// now — for the one-time migration that promotes a pre-existing account to
// the site_admin role the first time this version runs. After that, role is
// the only thing that matters; this name-matching mechanism is retired.
const MAX_CHARACTERS_PER_SESSION = Number(process.env.MAX_CHARACTERS_PER_SESSION) || 6;

if (!SESSION_SECRET || !SIGNUP_CODE) {
  console.error('Missing SESSION_SECRET or SIGNUP_CODE in .env — both are required.');
  process.exit(1);
}

app.use(express.json({ limit: '1mb' }));
app.use(cookieSession({
  name: 'session',
  keys: [SESSION_SECRET],
  maxAge: 365 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  // Secure follows the request. HTTPS, including X-Forwarded-Proto from the
  // loopback proxy, gets the flag; http://localhost does not, or login breaks.
}));

// Rate limiting on auth endpoints specifically — these are the ones worth
// protecting against automated password guessing. Deliberately not applied
// globally: a broad limit would throttle legitimate gameplay traffic
// (character saves, dice-adjacent reads) for no security benefit.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 FAILED attempts per IP per window — generous for real use, tight for brute force
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // only failures count — a busy household signing up shouldn't trip this
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});

function generateInviteCode() {
  const raw = crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x');
  return raw.toUpperCase();
}

function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Not signed in.' });
  }
  const user = db.prepare('SELECT id, display_name, role, session_generation FROM users WHERE id = ?').get(req.session.userId);
  if (!user) {
    req.session = null;
    return res.status(401).json({ error: 'Session no longer valid.' });
  }
  // Cookies from before this column existed have no generation and match 0.
  // A password reset bumps the column, so those cookies stop matching.
  const cookieGeneration = req.session.generation == null ? 0 : Number(req.session.generation);
  if (cookieGeneration !== Number(user.session_generation)) {
    req.session = null;
    return res.status(401).json({ error: 'Session no longer valid.' });
  }
  req.user = { id: user.id, display_name: user.display_name, role: user.role };
  next();
}

function isMember(sessionId, userId) {
  return !!db.prepare('SELECT 1 FROM session_members WHERE session_id = ? AND user_id = ?').get(sessionId, userId);
}
// "Admin" in route names means a GM of that session. A session can have several.
function isSessionAdmin(sessionId, userId) {
  const row = db.prepare('SELECT role FROM session_members WHERE session_id = ? AND user_id = ?').get(sessionId, userId);
  return !!row && row.role === 'gm';
}
function sessionGmIds(sessionId) {
  return db.prepare("SELECT user_id FROM session_members WHERE session_id = ? AND role = 'gm'")
    .all(sessionId)
    .map(r => r.user_id);
}
function publishToGms(sessionId, event) {
  publish(sessionId, event, { userIds: sessionGmIds(sessionId) });
}
function publishToPlayers(sessionId, event) {
  publish(sessionId, event, { exceptUserIds: sessionGmIds(sessionId) });
}
function isSiteAdmin(user) {
  return user.role === 'site_admin';
}
function requireSiteAdmin(req, res, next) {
  if (!isSiteAdmin(req.user)) return res.status(403).json({ error: 'Site admin only.' });
  next();
}

function tableVitals(data) {
  const v = data && data.vitals && typeof data.vitals === 'object' ? data.vitals : {};
  return {
    ac: Number.isFinite(Number(v.ac)) ? Number(v.ac) : 10,
    hpCur: Number.isFinite(Number(v.hpCur)) ? Number(v.hpCur) : 0,
    hpMax: Number.isFinite(Number(v.hpMax)) ? Number(v.hpMax) : 0,
    tempHp: Number.isFinite(Number(v.tempHp)) ? Math.max(0, Number(v.tempHp)) : 0,
    conditions: typeof v.conditions === 'string' ? v.conditions : '',
  };
}

function publishCharacter(characterId) {
  const row = db.prepare(`
    SELECT c.id, c.name, c.data, c.updated_at, c.user_id, c.session_id, u.display_name AS ownerName
    FROM characters c JOIN users u ON u.id = c.user_id
    WHERE c.id = ?
  `).get(characterId);
  if (!row || !isMember(row.session_id, row.user_id)) return;
  const data = parseStoredCharacter(row.data, row.id);
  const character = {
    id: row.id,
    name: row.name,
    updatedAt: row.updated_at,
    ownerId: row.user_id,
    ownerName: row.ownerName,
    ...tableVitals(data),
  };
  const ownerId = Number(row.user_id);
  // GMs and other players get the roster fields the table already shows.
  // Spell slots and limited uses go only to the owner, so their open sheet
  // can merge a combat edit without telling the rest of the table.
  publish(row.session_id, { type: 'character', character }, { exceptUserIds: [ownerId] });
  publish(row.session_id, {
    type: 'character',
    character: {
      ...character,
      slots: data ? data.slots : [],
      resourcesUsed: data && data.vitals.resourcesUsed ? data.vitals.resourcesUsed : {},
      spellFreeUsed: spellFreeUses(data),
    },
  }, { userIds: [ownerId] });
}

function publishCharacterRemoved(sessionId, characterId) {
  publish(sessionId, { type: 'character-removed', characterId });
}

const VERSION_SNAPSHOT_MIN_GAP_MINUTES = 10;
const VERSION_KEEP_MAX = 20;

// updated_at is the If-Match token. Milliseconds, and never equal to the
// previous value, so two saves in the same second cannot both match.
function formatUpdatedAt(ms) {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 23)}`;
}

function nextUpdatedAt(current) {
  const parsed = typeof current === 'string' ? Date.parse(`${current.replace(' ', 'T')}Z`) : NaN;
  let ms = Date.now();
  if (Number.isFinite(parsed) && ms <= parsed) ms = parsed + 1;
  let stamp = formatUpdatedAt(ms);
  if (stamp === current) stamp = formatUpdatedAt(ms + 1);
  return stamp;
}

// setClause is a fixed column list from the caller, never request text.
// When ifMatch is set, the write lands only if that token is still current.
function commitCharacterUpdate(id, ifMatch, setClause, params) {
  const run = db.transaction(() => {
    const row = db.prepare('SELECT data, updated_at FROM characters WHERE id = ?').get(id);
    if (!row) return { missing: true };
    if (ifMatch && ifMatch !== row.updated_at) return { conflict: true, updatedAt: row.updated_at };
    const updatedAt = nextUpdatedAt(row.updated_at);
    const info = ifMatch
      ? db.prepare(`UPDATE characters SET ${setClause}, updated_at = ? WHERE id = ? AND updated_at = ?`)
        .run(...params, updatedAt, id, row.updated_at)
      : db.prepare(`UPDATE characters SET ${setClause}, updated_at = ? WHERE id = ?`)
        .run(...params, updatedAt, id);
    if (info.changes === 0) {
      const current = db.prepare('SELECT updated_at FROM characters WHERE id = ?').get(id);
      if (!current) return { missing: true };
      return { conflict: true, updatedAt: current.updated_at };
    }
    return { updatedAt, previousData: row.data };
  });
  return run();
}

function maybeSnapshot(characterId, previousData) {
  const lastVersion = db.prepare(
    'SELECT saved_at FROM character_versions WHERE character_id = ? ORDER BY saved_at DESC LIMIT 1'
  ).get(characterId);
  const shouldSnapshot = !lastVersion ||
    (Date.now() - new Date(lastVersion.saved_at + 'Z').getTime()) > VERSION_SNAPSHOT_MIN_GAP_MINUTES * 60 * 1000;
  if (!shouldSnapshot) return;
  db.prepare('INSERT INTO character_versions (character_id, data) VALUES (?, ?)').run(characterId, previousData);
  const excess = db.prepare(
    'SELECT id FROM character_versions WHERE character_id = ? ORDER BY saved_at DESC LIMIT -1 OFFSET ?'
  ).all(characterId, VERSION_KEEP_MAX);
  excess.forEach(v => db.prepare('DELETE FROM character_versions WHERE id = ?').run(v.id));
}

// Friend-group dice can come in bursts (advantage, damage, a handful of attacks).
// Cap announcements per player so a stuck client cannot fill the log.
const rollWindows = new Map();
const chatWindows = new Map();
function allowBurst(windows, userId, limit) {
  const now = Date.now();
  const recent = (windows.get(userId) || []).filter((t) => now - t < 60_000);
  if (recent.length >= limit) {
    windows.set(userId, recent);
    return false;
  }
  recent.push(now);
  windows.set(userId, recent);
  return true;
}
function allowRoll(userId) {
  return allowBurst(rollWindows, userId, 60);
}
function allowChat(userId) {
  return allowBurst(chatWindows, userId, 40);
}

function boundedInt(value, min, max) {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

// ---------- Auth ----------
// One endpoint handles two cases based on whether the caller already has a
// Two distinct gates, kept deliberately separate: SIGNUP_CODE controls
// whether someone can have an account on this server AT ALL (a general,
// platform-level code — not tied to any campaign). Once they have an
// account, a session's own invite code controls which specific campaign(s)
// they can see — entered from inside the Vault, never at signup.

app.post('/api/signup', authLimiter, async (req, res) => {
  const { signupCode, displayName, password } = req.body || {};
  if (!signupCode || signupCode.trim() !== SIGNUP_CODE.trim()) {
    return res.status(403).json({ error: 'Invalid signup code.' });
  }
  const name = (displayName || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Choose a display name.' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

  const existing = db.prepare('SELECT id FROM users WHERE display_name = ?').get(name);
  if (existing) {
    return res.status(409).json({ error: 'That name is already taken — pick another, or sign in instead if it\'s you.' });
  }

  const hash = await bcrypt.hash(password, 10);
  let info;
  try {
    info = db.prepare('INSERT INTO users (display_name, password_hash) VALUES (?, ?)').run(name, hash);
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That name is already taken — pick another, or sign in instead if it\'s you.' });
    }
    console.error('Could not create account', err && err.code);
    return res.status(500).json({ error: 'Could not create the account.' });
  }

  // The very first account ever created on this server becomes site admin
  // automatically. Safe in a way name-matching wasn't: id=1 can only ever
  // be true once in this table's entire history (AUTOINCREMENT never
  // reuses ids, even after deletion), so this can't be retriggered later
  // by someone signing up with a particular name.
  if (info.lastInsertRowid === 1) {
    db.prepare("UPDATE users SET role = 'site_admin' WHERE id = 1").run();
  }

  const created = db.prepare('SELECT session_generation FROM users WHERE id = ?').get(info.lastInsertRowid);
  req.session.userId = info.lastInsertRowid;
  req.session.generation = created.session_generation;
  res.json({ user: { id: info.lastInsertRowid, displayName: name } });
});

app.post('/api/login', authLimiter, async (req, res) => {
  const { displayName, password } = req.body || {};
  if (!displayName || !password) return res.status(400).json({ error: 'Name and password required.' });
  const user = db.prepare('SELECT * FROM users WHERE display_name = ?').get(displayName.trim());
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'That name and password combination wasn\'t recognized.' });
  }
  req.session.userId = user.id;
  req.session.generation = user.session_generation;
  res.json({ user: { id: user.id, displayName: user.display_name } });
});

// Joining a session always requires being signed in already — this is pure
// session-membership, no account creation happens here anymore.
app.post('/api/join-session', requireAuth, authLimiter, (req, res) => {
  const { inviteCode } = req.body || {};
  if (!inviteCode) return res.status(400).json({ error: 'Invite code required.' });

  const targetSession = db.prepare('SELECT * FROM sessions WHERE invite_code = ?').get(inviteCode.trim());
  if (!targetSession) return res.status(403).json({ error: 'Invalid invite code.' });

  db.prepare('INSERT OR IGNORE INTO session_members (session_id, user_id) VALUES (?, ?)').run(targetSession.id, req.user.id);

  res.json({ session: { id: targetSession.id, name: targetSession.name } });
});

app.post('/api/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.id, displayName: req.user.display_name, isSiteAdmin: isSiteAdmin(req.user) } });
});

app.patch('/api/me', requireAuth, (req, res) => {
  const { displayName } = req.body || {};
  const name = (displayName || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Choose a display name.' });
  const existing = db.prepare('SELECT id FROM users WHERE display_name = ? AND id != ?').get(name, req.user.id);
  if (existing) return res.status(409).json({ error: 'That name is already taken.' });
  try {
    const info = db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, req.user.id);
    if (info.changes === 0) return res.status(401).json({ error: 'Session no longer valid.' });
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That name is already taken.' });
    }
    console.error('Could not update display name', err && err.code);
    return res.status(500).json({ error: 'Could not update your name.' });
  }
  res.json({ user: { id: req.user.id, displayName: name, isSiteAdmin: isSiteAdmin(req.user) } });
});

// A wrong current password counts toward the auth limiter. The new hash
// bumps session_generation so other browsers are signed out, then this
// cookie is moved forward so the browser that just changed it stays in.
app.post('/api/me/password', requireAuth, authLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Current and new password required.' });
  }
  if (newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const user = db.prepare('SELECT password_hash, session_generation FROM users WHERE id = ?').get(req.user.id);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    return res.status(400).json({ error: 'Current password is wrong.' });
  }
  const hash = await bcrypt.hash(newPassword, 10);
  const info = db.prepare('UPDATE users SET password_hash = ?, session_generation = session_generation + 1 WHERE id = ?').run(hash, req.user.id);
  if (info.changes === 0) return res.status(401).json({ error: 'Session no longer valid.' });
  req.session.generation = Number(user.session_generation) + 1;
  res.json({ ok: true });
});

// ---------- Site Admin (role-based — see the "role" column on users) ----------

app.get('/api/admin/overview', requireAuth, requireSiteAdmin, (req, res) => {
  const users = db.prepare('SELECT id, display_name AS displayName, role, created_at AS createdAt FROM users ORDER BY id ASC').all();
  const sessions = db.prepare(`
    SELECT s.id, s.name, s.invite_code AS inviteCode, s.created_by AS createdBy, u.display_name AS adminName,
      (SELECT COUNT(*) FROM session_members sm WHERE sm.session_id = s.id) AS memberCount,
      (SELECT COUNT(*) FROM characters c WHERE c.session_id = s.id) AS characterCount
    FROM sessions s LEFT JOIN users u ON u.id = s.created_by
    ORDER BY s.id ASC
  `).all();
  const characters = db.prepare(`
    SELECT c.id, c.name, c.updated_at AS updatedAt, u.display_name AS ownerName, s.name AS sessionName
    FROM characters c JOIN users u ON u.id = c.user_id JOIN sessions s ON s.id = c.session_id
    ORDER BY c.updated_at DESC
  `).all();
  res.json({ users, sessions, characters });
});

app.post('/api/admin/users/:id/promote', requireAuth, requireSiteAdmin, (req, res) => {
  const info = db.prepare("UPDATE users SET role = 'site_admin' WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'User not found.' });
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/demote', requireAuth, requireSiteAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const adminCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'site_admin'").get().n;
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'site_admin' && adminCount <= 1) {
    return res.status(400).json({ error: "Can't remove the last site admin — promote someone else first." });
  }
  db.prepare("UPDATE users SET role = 'player' WHERE id = ?").run(targetId);
  res.json({ ok: true });
});

app.delete('/api/admin/users/:id', requireAuth, requireSiteAdmin, async (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) return res.status(400).json({ error: "You can't delete your own account from here." });
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'site_admin') {
    const adminCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'site_admin'").get().n;
    if (adminCount <= 1) return res.status(400).json({ error: "Can't delete the last site admin — promote someone else first." });
  }
  const memberships = db.prepare('SELECT session_id FROM session_members WHERE user_id = ?').all(targetId);
  for (const membership of memberships) {
    disconnect(membership.session_id, targetId);
    await removeCallPeer(membership.session_id, targetId, publish);
  }
  const info = db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  if (info.changes === 0) return res.status(404).json({ error: 'User not found.' });
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/reset-password', requireAuth, requireSiteAdmin, async (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const hash = await bcrypt.hash(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ?, session_generation = session_generation + 1 WHERE id = ?').run(hash, user.id);
  res.json({ ok: true });
});

app.patch('/api/admin/users/:id', requireAuth, requireSiteAdmin, (req, res) => {
  const { displayName } = req.body || {};
  const name = (displayName || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Name required.' });
  const existing = db.prepare('SELECT id FROM users WHERE display_name = ? AND id != ?').get(name, req.params.id);
  if (existing) return res.status(409).json({ error: 'That name is already taken.' });
  const info = db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'User not found.' });
  res.json({ ok: true });
});

app.delete('/api/admin/sessions/:id', requireAuth, requireSiteAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM sessions WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Session not found.' });
  res.json({ ok: true });
});

app.delete('/api/admin/characters/:id', requireAuth, requireSiteAdmin, (req, res) => {
  const row = db.prepare('SELECT id, session_id FROM characters WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Character not found.' });
  db.prepare('DELETE FROM characters WHERE id = ?').run(row.id);
  publishCharacterRemoved(row.session_id, row.id);
  res.json({ ok: true });
});

// ---------- Sessions ----------

app.get('/api/sessions', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT s.id, s.name, m.role,
      (SELECT COUNT(*) FROM session_members sm WHERE sm.session_id = s.id) AS memberCount,
      (SELECT COUNT(*) FROM characters c JOIN session_members cm
        ON cm.session_id = c.session_id AND cm.user_id = c.user_id
        WHERE c.session_id = s.id) AS characterCount
    FROM sessions s
    JOIN session_members m ON m.session_id = s.id
    WHERE m.user_id = ?
    ORDER BY s.created_at DESC
  `).all(req.user.id);
  res.json({
    sessions: rows.map(r => ({
      id: r.id, name: r.name, memberCount: r.memberCount, characterCount: r.characterCount,
      isAdmin: r.role === 'gm',
    })),
  });
});

app.post('/api/sessions', requireAuth, (req, res) => {
  const name = (req.body && req.body.name || '').trim().slice(0, 60) || 'New Campaign';
  const inviteCode = generateInviteCode();
  const info = db.prepare('INSERT INTO sessions (name, invite_code, created_by) VALUES (?, ?, ?)')
    .run(name, inviteCode, req.user.id);
  db.prepare("INSERT INTO session_members (session_id, user_id, role) VALUES (?, ?, 'gm')").run(info.lastInsertRowid, req.user.id);
  res.json({ id: info.lastInsertRowid, name, inviteCode });
});

function sessionMembers(sessionId) {
  return db.prepare(`
    SELECT u.id, u.display_name AS displayName, sm.joined_at AS joinedAt, sm.role
    FROM session_members sm JOIN users u ON u.id = sm.user_id
    WHERE sm.session_id = ? ORDER BY sm.joined_at ASC
  `).all(sessionId);
}

app.get('/api/sessions/:id', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!s || !isMember(s.id, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  const admin = isSessionAdmin(s.id, req.user.id);
  const payload = { id: s.id, name: s.name, isAdmin: admin, members: sessionMembers(s.id) };
  if (admin) payload.inviteCode = s.invite_code;
  res.json(payload);
});

// Loads a session the caller runs. Non-members get 404 so ids are not probeable.
function gmSession(req, res) {
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!s || !isMember(s.id, req.user.id)) {
    res.status(404).json({ error: 'Session not found.' });
    return null;
  }
  if (!isSessionAdmin(s.id, req.user.id)) {
    res.status(403).json({ error: 'Only a GM can do that.' });
    return null;
  }
  return s;
}

function publishMembersChanged(sessionId) {
  publish(sessionId, { type: 'members-changed' });
}

app.post('/api/sessions/:id/regenerate-code', requireAuth, (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  const inviteCode = generateInviteCode();
  db.prepare('UPDATE sessions SET invite_code = ? WHERE id = ?').run(inviteCode, s.id);
  res.json({ inviteCode });
});

app.delete('/api/sessions/:id/members/:userId', requireAuth, async (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  const targetId = Number(req.params.userId);
  if (targetId === req.user.id) return res.status(400).json({ error: 'Use Leave session to remove yourself.' });
  if (!isMember(s.id, targetId)) return res.status(404).json({ error: 'That player is not in this session.' });
  const removedCharacters = db.prepare('SELECT id FROM characters WHERE session_id = ? AND user_id = ?').all(s.id, targetId);
  db.transaction(() => {
    db.prepare('DELETE FROM characters WHERE session_id = ? AND user_id = ?').run(s.id, targetId);
    db.prepare('DELETE FROM session_members WHERE session_id = ? AND user_id = ?').run(s.id, targetId);
  })();
  disconnect(s.id, targetId);
  await removeCallPeer(s.id, targetId, publish);
  removedCharacters.forEach((c) => publishCharacterRemoved(s.id, c.id));
  publishMembersChanged(s.id);
  res.json({ ok: true });
});

app.post('/api/sessions/:id/members/:userId/role', requireAuth, (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  const role = req.body && req.body.role;
  if (role !== 'gm' && role !== 'player') return res.status(400).json({ error: 'Role must be gm or player.' });
  const targetId = Number(req.params.userId);
  const target = db.prepare('SELECT role FROM session_members WHERE session_id = ? AND user_id = ?').get(s.id, targetId);
  if (!target) return res.status(404).json({ error: 'That player is not in this session.' });
  if (target.role === 'gm' && role === 'player' && sessionGmIds(s.id).length <= 1) {
    return res.status(409).json({ error: 'A session needs at least one GM. Make someone else GM first.' });
  }
  db.prepare('UPDATE session_members SET role = ? WHERE session_id = ? AND user_id = ?').run(role, s.id, targetId);
  publishMembersChanged(s.id);
  res.json({ ok: true, members: sessionMembers(s.id) });
});

app.post('/api/sessions/:id/transfer', requireAuth, (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  const targetId = boundedInt(req.body && req.body.userId, 1, Number.MAX_SAFE_INTEGER);
  if (targetId === null) return res.status(400).json({ error: 'userId required.' });
  if (targetId === req.user.id) return res.status(400).json({ error: 'You are already GM.' });
  if (!isMember(s.id, targetId)) return res.status(404).json({ error: 'That player is not in this session.' });
  db.transaction(() => {
    db.prepare("UPDATE session_members SET role = 'gm' WHERE session_id = ? AND user_id = ?").run(s.id, targetId);
    db.prepare("UPDATE session_members SET role = 'player' WHERE session_id = ? AND user_id = ?").run(s.id, req.user.id);
    db.prepare('UPDATE sessions SET created_by = ? WHERE id = ?').run(targetId, s.id);
  })();
  publishMembersChanged(s.id);
  res.json({ ok: true, members: sessionMembers(s.id) });
});

// Characters stay with their owner and reappear if they rejoin with the invite code.
app.post('/api/sessions/:id/leave', requireAuth, async (req, res) => {
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!s || !isMember(s.id, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  if (isSessionAdmin(s.id, req.user.id) && sessionGmIds(s.id).length <= 1) {
    return res.status(409).json({ error: 'You are the only GM. Hand the role to someone before leaving.' });
  }
  const hidden = db.prepare('SELECT id FROM characters WHERE session_id = ? AND user_id = ?').all(s.id, req.user.id);
  db.prepare('DELETE FROM session_members WHERE session_id = ? AND user_id = ?').run(s.id, req.user.id);
  disconnect(s.id, req.user.id);
  await removeCallPeer(s.id, req.user.id, publish);
  hidden.forEach((c) => publishCharacterRemoved(s.id, c.id));
  publishMembersChanged(s.id);
  res.json({ ok: true });
});

app.delete('/api/sessions/:id', requireAuth, (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id); // cascades members + characters
  res.json({ ok: true });
});

// ---------- Vault (a player's own characters, across all sessions) ----------

app.get('/api/vault', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT c.id, c.name, c.updated_at AS updatedAt, c.session_id AS sessionId, s.name AS sessionName
    FROM characters c JOIN sessions s ON s.id = c.session_id
    JOIN session_members m ON m.session_id = c.session_id AND m.user_id = c.user_id
    WHERE c.user_id = ?
    ORDER BY c.updated_at DESC
  `).all(req.user.id);
  res.json({ characters: rows });
});

// ---------- Characters within a session (shared, read-only for non-owners) ----------

app.get('/api/sessions/:id/characters', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  const rows = db.prepare(`
    SELECT c.id, c.name, c.data, c.updated_at AS updatedAt, c.user_id AS ownerId, u.display_name AS ownerName
    FROM characters c JOIN users u ON u.id = c.user_id
    JOIN session_members m ON m.session_id = c.session_id AND m.user_id = c.user_id
    WHERE c.session_id = ?
    ORDER BY c.updated_at DESC
  `).all(sessionId);
  res.json({
    characters: rows.map(r => ({
      id: r.id,
      name: r.name,
      updatedAt: r.updatedAt,
      ownerId: r.ownerId,
      ownerName: r.ownerName,
      isOwner: r.ownerId === req.user.id,
      ...tableVitals(parseStoredCharacter(r.data, r.id)),
    })),
    limit: MAX_CHARACTERS_PER_SESSION,
    countForYou: rows.filter(r => r.ownerId === req.user.id).length,
  });
});

app.post('/api/characters', requireAuth, (req, res) => {
  const sessionId = req.body && req.body.sessionId;
  if (!sessionId) return res.status(400).json({ error: 'sessionId required.' });
  if (!isMember(sessionId, req.user.id)) return res.status(403).json({ error: 'Not a member of that session.' });

  const existing = db.prepare('SELECT COUNT(*) AS n FROM characters WHERE session_id = ? AND user_id = ?')
    .get(sessionId, req.user.id).n;
  if (existing >= MAX_CHARACTERS_PER_SESSION) {
    return res.status(429).json({ error: `You've reached the limit of ${MAX_CHARACTERS_PER_SESSION} characters for this session.` });
  }

  const data = defaultTemplate();
  const updatedAt = nextUpdatedAt(null);
  const info = db.prepare('INSERT INTO characters (user_id, session_id, name, data, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, sessionId, data.charName, JSON.stringify(data), updatedAt);
  publishCharacter(info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid, data });
});

app.get('/api/characters/:id', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT c.*, u.display_name AS ownerName, s.name AS sessionName
    FROM characters c JOIN users u ON u.id = c.user_id JOIN sessions s ON s.id = c.session_id
    WHERE c.id = ?
  `).get(req.params.id);
  if (!row || !isMember(row.session_id, req.user.id) || !isMember(row.session_id, row.user_id)) {
    return res.status(404).json({ error: 'Character not found.' });
  }
  const data = parseStoredCharacter(row.data, row.id);
  if (!data) return res.status(500).json({ error: 'Character data could not be read.' });
  res.json({
    id: row.id, name: row.name, data, updatedAt: row.updated_at,
    ownerId: row.user_id, ownerName: row.ownerName, isOwner: row.user_id === req.user.id,
    sessionId: row.session_id, sessionName: row.sessionName,
  });
});

app.put('/api/characters/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, data, updated_at FROM characters WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Character not found, or not yours to edit.' });

  // Optional If-Match (the updatedAt from GET). Old clients that omit it still
  // save. Two requests that send the same token must not both commit.
  const ifMatch = req.get('If-Match');
  if (ifMatch && ifMatch !== row.updated_at) {
    return res.status(409).json({
      error: 'Character was saved elsewhere. Reload to continue.',
      updatedAt: row.updated_at,
    });
  }

  const existing = parseStoredCharacter(row.data, row.id) || {};
  const merged = mergeCharacterData(req.body, existing);
  if (!merged.ok) return res.status(400).json({ error: merged.error });
  const data = merged.data;

  const name = (data.charName || 'Unnamed').slice(0, 80);
  const saved = commitCharacterUpdate(req.params.id, ifMatch, 'data = ?, name = ?', [JSON.stringify(data), name]);
  if (!saved || saved.missing) return res.status(404).json({ error: 'Character not found, or not yours to edit.' });
  if (saved.conflict) {
    return res.status(409).json({
      error: 'Character was saved elsewhere. Reload to continue.',
      updatedAt: saved.updatedAt,
    });
  }
  maybeSnapshot(req.params.id, saved.previousData);
  publishCharacter(req.params.id);
  res.json({ ok: true, updatedAt: saved.updatedAt });
});

app.get('/api/characters/:id/versions', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Character not found, or not yours.' });
  const versions = db.prepare(
    'SELECT id, saved_at AS savedAt FROM character_versions WHERE character_id = ? ORDER BY saved_at DESC'
  ).all(req.params.id);
  res.json({ versions });
});

app.post('/api/characters/:id/versions/:versionId/restore', requireAuth, (req, res) => {
  const charRow = db.prepare('SELECT id, data, updated_at FROM characters WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!charRow) return res.status(404).json({ error: 'Character not found, or not yours.' });
  const version = db.prepare(
    'SELECT data FROM character_versions WHERE id = ? AND character_id = ?'
  ).get(req.params.versionId, req.params.id);
  if (!version) return res.status(404).json({ error: 'Version not found.' });

  // Snapshot the CURRENT state before restoring, so restoring is itself undoable.
  db.prepare('INSERT INTO character_versions (character_id, data) VALUES (?, ?)').run(req.params.id, charRow.data);

  const current = parseStoredCharacter(charRow.data, charRow.id) || {};
  const incoming = parseStoredCharacter(version.data, req.params.id);
  if (!incoming) return res.status(500).json({ error: 'That version could not be read.' });
  const merged = mergeCharacterData(incoming, current);
  if (!merged.ok) return res.status(400).json({ error: merged.error });
  const restoredData = merged.data;
  const name = (restoredData.charName || 'Unnamed').slice(0, 80);
  const saved = commitCharacterUpdate(req.params.id, null, 'data = ?, name = ?', [JSON.stringify(restoredData), name]);
  if (!saved || saved.missing) return res.status(404).json({ error: 'Character not found, or not yours.' });
  publishCharacter(req.params.id);
  res.json({ ok: true, data: restoredData });
});

// Moving a character between sessions is owner-only, and restricted to
// sessions the owner is already a member of — otherwise they'd immediately
// lose access to their own character, since every read/write check requires
// session membership, not just ownership.
app.put('/api/characters/:id/move', requireAuth, (req, res) => {
  const targetSessionId = req.body && req.body.targetSessionId;
  if (!targetSessionId) return res.status(400).json({ error: 'targetSessionId required.' });

  const row = db.prepare('SELECT id, session_id FROM characters WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Character not found, or not yours to move.' });

  if (Number(targetSessionId) === row.session_id) return res.status(400).json({ error: 'Already in that session.' });
  if (!isMember(targetSessionId, req.user.id)) return res.status(403).json({ error: "You're not a member of that session." });

  const existing = db.prepare('SELECT COUNT(*) AS n FROM characters WHERE session_id = ? AND user_id = ?')
    .get(targetSessionId, req.user.id).n;
  if (existing >= MAX_CHARACTERS_PER_SESSION) {
    return res.status(429).json({ error: `You've reached the limit of ${MAX_CHARACTERS_PER_SESSION} characters for that session.` });
  }

  const saved = commitCharacterUpdate(req.params.id, null, 'session_id = ?', [targetSessionId]);
  if (!saved || saved.missing) return res.status(404).json({ error: 'Character not found, or not yours to move.' });
  publishCharacterRemoved(row.session_id, row.id);
  publishCharacter(row.id);
  res.json({ ok: true });
});

app.delete('/api/characters/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  const owner = !!row && row.user_id === req.user.id;
  const admin = !!row && isSessionAdmin(row.session_id, req.user.id);
  // Same body as a missing id, so a signed-in user cannot probe which ids exist.
  // The owner and a GM of that session still get the real result.
  if (!row || (!owner && !admin)) return res.status(404).json({ error: 'Character not found.' });
  db.prepare('DELETE FROM characters WHERE id = ?').run(req.params.id);
  publishCharacterRemoved(row.session_id, row.id);
  res.json({ ok: true });
});

// Combat updates from the table. Owner-only, and only the fields the table
// shows, so a damage click does not rewrite spells or backstory.
app.patch('/api/characters/:id/vitals', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, data, updated_at, user_id FROM characters WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Character not found, or not yours to edit.' });

  const ifMatch = req.get('If-Match');
  if (!ifMatch) return res.status(400).json({ error: 'If-Match required.' });
  if (ifMatch !== row.updated_at) {
    return res.status(409).json({
      error: 'Character was saved elsewhere. Reload to continue.',
      updatedAt: row.updated_at,
    });
  }

  const body = req.body || {};
  const hasHp = Object.prototype.hasOwnProperty.call(body, 'hpCur');
  const hasMax = Object.prototype.hasOwnProperty.call(body, 'hpMax');
  const hasAc = Object.prototype.hasOwnProperty.call(body, 'ac');
  const hasConditions = Object.prototype.hasOwnProperty.call(body, 'conditions');
  if (!hasHp && !hasMax && !hasAc && !hasConditions) {
    return res.status(400).json({ error: 'No vitals to update.' });
  }

  const existing = parseStoredCharacter(row.data, row.id);
  if (!existing) return res.status(500).json({ error: 'Character data could not be read.' });

  const next = {
    hpCur: hasHp ? boundedInt(body.hpCur, -999, 9999) : existing.vitals.hpCur,
    hpMax: hasMax ? boundedInt(body.hpMax, 0, 9999) : existing.vitals.hpMax,
    ac: hasAc ? boundedInt(body.ac, 0, 99) : existing.vitals.ac,
  };
  if (next.hpCur === null || next.hpMax === null || next.ac === null) {
    return res.status(400).json({ error: 'Vitals must be whole numbers in range.' });
  }
  if (hasConditions && typeof body.conditions !== 'string') {
    return res.status(400).json({ error: 'Conditions must be text.' });
  }

  existing.vitals.hpCur = next.hpCur;
  existing.vitals.hpMax = next.hpMax;
  existing.vitals.ac = next.ac;
  if (hasConditions) existing.vitals.conditions = plainText(body.conditions, CONDITIONS_MAX);

  const merged = mergeCharacterData(existing, existing);
  if (!merged.ok) return res.status(400).json({ error: merged.error });

  const name = (merged.data.charName || 'Unnamed').slice(0, 80);
  const saved = commitCharacterUpdate(row.id, ifMatch, 'data = ?, name = ?', [JSON.stringify(merged.data), name]);
  if (!saved || saved.missing) return res.status(404).json({ error: 'Character not found, or not yours to edit.' });
  if (saved.conflict) {
    return res.status(409).json({
      error: 'Character was saved elsewhere. Reload to continue.',
      updatedAt: saved.updatedAt,
    });
  }
  maybeSnapshot(row.id, saved.previousData);
  publishCharacter(row.id);
  res.json({
    ok: true,
    updatedAt: saved.updatedAt,
    ...tableVitals(merged.data),
  });
});

function postSessionMessage(sessionId, userId, text) {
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
    FROM session_messages m
    JOIN users u ON u.id = m.user_id
    WHERE m.id = ?
  `).get(info.lastInsertRowid);
  if (message) publish(sessionId, { type: 'chat', message });
  return message;
}

// Combat state for the owner or any GM of the session. A GM's change is written
// to chat so the player sees what happened to their character.
app.patch('/api/sessions/:id/characters/:characterId/combat', requireAuth, (req, res) => {
  const sessionId = Number(req.params.id);
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  const row = db.prepare('SELECT id, data, updated_at, user_id FROM characters WHERE id = ? AND session_id = ?')
    .get(req.params.characterId, sessionId);
  if (!row || !isMember(sessionId, row.user_id)) return res.status(404).json({ error: 'Character not found.' });
  const owner = row.user_id === req.user.id;
  const gm = isSessionAdmin(sessionId, req.user.id);
  if (!owner && !gm) return res.status(403).json({ error: 'Only the owner or a GM can change this character.' });

  const ifMatch = req.get('If-Match');
  if (!ifMatch) return res.status(400).json({ error: 'If-Match required.' });
  if (ifMatch !== row.updated_at) {
    return res.status(409).json({ error: 'Character was saved elsewhere. Reload to continue.', updatedAt: row.updated_at });
  }

  const existing = parseStoredCharacter(row.data, row.id);
  if (!existing) return res.status(500).json({ error: 'Character data could not be read.' });
  const edit = applyCombatEdit(existing, req.body);
  if (!edit.ok) return res.status(400).json({ error: edit.error });
  const merged = mergeCharacterData(edit.data, existing);
  if (!merged.ok) return res.status(400).json({ error: merged.error });

  const saved = commitCharacterUpdate(row.id, ifMatch, 'data = ?', [JSON.stringify(merged.data)]);
  if (!saved || saved.missing) return res.status(404).json({ error: 'Character not found.' });
  if (saved.conflict) {
    return res.status(409).json({ error: 'Character was saved elsewhere. Reload to continue.', updatedAt: saved.updatedAt });
  }
  maybeSnapshot(row.id, saved.previousData);
  publishCharacter(row.id);
  const vitals = tableVitals(merged.data);
  if (!owner) {
    const hp = `${vitals.hpCur}/${vitals.hpMax}${vitals.tempHp ? ` +${vitals.tempHp} temp` : ''}`;
    postSessionMessage(sessionId, req.user.id, plainText(`GM: ${merged.data.charName} ${edit.changes.join(', ')}. HP ${hp}`, 500));
  }
  res.json({ ok: true, updatedAt: saved.updatedAt, ...vitals, slots: merged.data.slots, resourcesUsed: merged.data.vitals.resourcesUsed || {}, spellFreeUsed: spellFreeUses(merged.data) });
});

const ROLL_SELECT = `
  SELECT r.id, r.user_id AS userId, u.display_name AS displayName,
    r.character_id AS characterId, c.name AS characterName,
    r.label, r.detail, r.total, r.hidden, r.kind, r.applied, r.target_token_id AS targetTokenId, r.created_at AS createdAt
  FROM session_rolls r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN characters c ON c.id = r.character_id
`;

const ROLL_KINDS = ['check', 'attack', 'damage'];

// A token the actor can see: GMs see every token in the session, players only
// the player layer of the active scene.
function visibleToken(tokenId, sessionId, gm) {
  const row = db.prepare(`
    SELECT t.id, t.layer, sc.active FROM tokens t JOIN scenes sc ON sc.id = t.scene_id
    WHERE t.id = ? AND sc.session_id = ?
  `).get(tokenId, sessionId);
  if (!row) return null;
  if (!gm && (row.layer !== 'player' || row.active !== 1)) return null;
  return row;
}

function rollJson(row) {
  return { ...row, hidden: row.hidden === 1, applied: row.applied === 1 };
}

// Players do not learn about tokens they cannot see, even by id.
function rollForPlayers(roll, sessionId) {
  if (roll.targetTokenId === null || visibleToken(roll.targetTokenId, sessionId, false)) return roll;
  return { ...roll, targetTokenId: null };
}

app.get('/api/sessions/:id/rolls', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  const gm = isSessionAdmin(sessionId, req.user.id);
  const rolls = db.prepare(`${ROLL_SELECT}
    WHERE r.session_id = ? AND (r.hidden = 0 OR ?)
    ORDER BY r.id DESC
    LIMIT 40
  `).all(sessionId, gm ? 1 : 0);
  res.json({ rolls: rolls.map((row) => (gm ? rollJson(row) : rollForPlayers(rollJson(row), sessionId))) });
});

app.post('/api/sessions/:id/rolls', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  if (!allowRoll(req.user.id)) return res.status(429).json({ error: 'Too many rolls. Wait a moment.' });

  const body = req.body || {};
  const label = plainText(typeof body.label === 'string' ? body.label : '', 80) || 'Roll';
  const detail = plainText(typeof body.detail === 'string' ? body.detail : '', 240);
  const total = boundedInt(body.total, -9999, 9999);
  if (total === null) return res.status(400).json({ error: 'Invalid roll total.' });
  if (body.hidden !== undefined && typeof body.hidden !== 'boolean') {
    return res.status(400).json({ error: 'hidden must be true or false.' });
  }
  const hidden = body.hidden === true;
  if (hidden && !isSessionAdmin(sessionId, req.user.id)) {
    return res.status(403).json({ error: 'Only a GM can roll in secret.' });
  }

  const kind = body.kind === undefined ? 'check' : body.kind;
  if (!ROLL_KINDS.includes(kind)) return res.status(400).json({ error: 'kind must be check, attack, or damage.' });
  let targetTokenId = null;
  if (body.targetTokenId !== undefined && body.targetTokenId !== null) {
    if (kind === 'check') return res.status(400).json({ error: 'Only attack and damage rolls can have a target.' });
    const target = visibleToken(body.targetTokenId, sessionId, isSessionAdmin(sessionId, req.user.id));
    if (!target) return res.status(400).json({ error: 'Target not found.' });
    targetTokenId = target.id;
  }

  let characterId = null;
  if (body.characterId !== undefined && body.characterId !== null && body.characterId !== '') {
    const character = db.prepare('SELECT id, user_id FROM characters WHERE id = ? AND session_id = ?')
      .get(body.characterId, sessionId);
    if (!character || character.user_id !== req.user.id) {
      return res.status(400).json({ error: 'That character is not yours in this session.' });
    }
    characterId = character.id;
  }

  const info = db.prepare(
    'INSERT INTO session_rolls (session_id, user_id, character_id, label, detail, total, hidden, kind, target_token_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(sessionId, req.user.id, characterId, label, detail, total, hidden ? 1 : 0, kind, targetTokenId);

  const roll = rollJson(db.prepare(`${ROLL_SELECT} WHERE r.id = ?`).get(info.lastInsertRowid));
  publishToGms(sessionId, { type: 'roll', roll });
  if (!hidden) publishToPlayers(sessionId, { type: 'roll', roll: rollForPlayers(roll, sessionId) });
  res.json({ roll });
});

app.post('/api/sessions/:id/rolls/:rollId/reveal', requireAuth, (req, res) => {
  const s = gmSession(req, res);
  if (!s) return;
  const row = db.prepare(`${ROLL_SELECT} WHERE r.id = ? AND r.session_id = ?`).get(req.params.rollId, s.id);
  if (!row) return res.status(404).json({ error: 'Roll not found.' });
  if (row.hidden === 1) db.prepare('UPDATE session_rolls SET hidden = 0 WHERE id = ?').run(row.id);
  const roll = rollJson({ ...row, hidden: 0 });
  publishToGms(s.id, { type: 'roll-revealed', roll });
  publishToPlayers(s.id, { type: 'roll-revealed', roll: rollForPlayers(roll, s.id) });
  res.json({ roll });
});

app.delete('/api/sessions/:id/rolls', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  if (!isSessionAdmin(sessionId, req.user.id)) return res.status(403).json({ error: 'Only the GM can clear the dice log.' });
  const removed = db.prepare('DELETE FROM session_rolls WHERE session_id = ?').run(sessionId);
  publish(sessionId, { type: 'rolls-cleared' });
  res.json({ ok: true, removed: removed.changes });
});

app.get('/api/sessions/:id/messages', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  const messages = db.prepare(`
    SELECT m.id, m.user_id AS userId, u.display_name AS displayName, m.body, m.created_at AS createdAt
    FROM session_messages m
    JOIN users u ON u.id = m.user_id
    WHERE m.session_id = ?
    ORDER BY m.id DESC
    LIMIT 80
  `).all(sessionId);
  res.json({ messages: messages.reverse() });
});

app.post('/api/sessions/:id/messages', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  if (!allowChat(req.user.id)) return res.status(429).json({ error: 'Too many messages. Wait a moment.' });

  const text = plainText(typeof req.body?.body === 'string' ? req.body.body : '', 500);
  if (!text) return res.status(400).json({ error: 'Write a message first.' });

  const message = postSessionMessage(sessionId, req.user.id, text);
  if (!message) return res.status(500).json({ error: 'Message was not saved.' });
  res.json({ message });
});

app.delete('/api/sessions/:id/messages', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });
  if (!isSessionAdmin(sessionId, req.user.id)) return res.status(403).json({ error: 'Only the GM can clear the chat.' });
  const removed = db.prepare('DELETE FROM session_messages WHERE session_id = ?').run(sessionId);
  publish(sessionId, { type: 'chat-cleared' });
  res.json({ ok: true, removed: removed.changes });
});

app.get('/api/sessions/:id/events', requireAuth, (req, res) => {
  const sessionId = req.params.id;
  if (!isMember(sessionId, req.user.id)) return res.status(404).json({ error: 'Session not found.' });

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  // Node's default request timeout would otherwise close a quiet table stream.
  if (req.socket) req.socket.setTimeout(0);
  res.write(`event: ready\ndata: ${JSON.stringify({ type: 'ready' })}\n\n`);

  const unsubscribe = subscribe(sessionId, res, req.user.id);
  const ping = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
});

// ---------- Table, handouts, and calls ----------
const routeDeps = { requireAuth, isMember, isSessionAdmin, publish, publishToGms, publishToPlayers, plainText };
registerNpcRoutes(app, routeDeps);
const { publishEncounter } = registerEncounterRoutes(app, routeDeps);
registerTableRoutes(app, { ...routeDeps, publishEncounter });

// ---------- Static frontend ----------
// Old bookmarks still use *.html query-string URLs. The Next UI lives at
// trailing-slash paths (/vault/, /sheet/?id=…). Keep both working.
const HTML_REDIRECTS = {
  '/vault.html': '/vault/',
  '/characters.html': '/vault/',
  '/session.html': '/session/',
  '/sheet.html': '/sheet/',
  '/import.html': '/import/',
  '/admin.html': '/admin/',
  '/compendium.html': '/compendium/',
  '/glossary.html': '/glossary/',
  '/index.html': '/',
};
app.get(Object.keys(HTML_REDIRECTS), (req, res) => {
  const dest = HTML_REDIRECTS[req.path];
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(301, dest + query);
});

const nextOut = path.join(__dirname, 'web', 'out');
if (fs.existsSync(nextOut)) {
  app.use(express.static(nextOut));
}
app.use(express.static(path.join(__dirname, 'public')));

function startProcessLog() {
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  const timer = setInterval(() => {
    const delayMs = (loopDelay.mean / 1e6).toFixed(1);
    console.log(`process sseClients=${subscriberCount()} rssBytes=${process.memoryUsage().rss} eventLoopDelayMs=${delayMs}`);
    loopDelay.reset();
  }, 60 * 1000);
  timer.unref();
}

async function main() {
  await startLiveBus(writeLocal);
  startProcessLog();
  app.listen(PORT, () => {
    console.log(`dnd-app listening on http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error('Server failed to start', {
    message: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
