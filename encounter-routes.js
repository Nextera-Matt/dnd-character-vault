// Initiative tracker: one running encounter per session. Entries point at
// tokens; clients look up names from the tokens they can already see.
// Players never receive entries for GM-layer tokens or tokens on an inactive scene.
const db = require('./db');
const { visibleTokenIdSet } = require('./table-routes');

const MAX_ENTRIES = 60;
const INITIATIVE_MIN = -20;
const INITIATIVE_MAX = 60;

function wholeNumber(value, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

function encounterRow(sessionId) {
  return db.prepare('SELECT * FROM encounters WHERE session_id = ?').get(sessionId) || null;
}

// Highest initiative first; ties keep the order entries were added.
function orderedEntries(encounterId) {
  return db.prepare(`
    SELECT e.id, e.token_id AS tokenId, e.initiative, t.layer, t.owner_user_id AS ownerUserId, sc.active AS sceneActive
    FROM encounter_entries e
    JOIN tokens t ON t.id = e.token_id
    JOIN scenes sc ON sc.id = t.scene_id
    WHERE e.encounter_id = ?
    ORDER BY e.initiative DESC, e.id ASC
  `).all(encounterId);
}

function visibleToPlayers(entry) {
  return entry.layer === 'player' && entry.sceneActive === 1;
}

function publicEntry(entry) {
  return { id: entry.id, tokenId: entry.tokenId, initiative: entry.initiative };
}

// When the real turn is hidden, keep the previous combatant a player can see
// so the list does not go blank and advertise a secret turn.
function lastVisibleActive(all, activeId, canSee) {
  const index = all.findIndex((entry) => entry.id === activeId);
  if (index < 0) return null;
  for (let step = 0; step < all.length; step += 1) {
    const entry = all[(index - step + all.length) % all.length];
    if (canSee(entry)) return entry;
  }
  return null;
}

function encounterView(row, forGm, userId) {
  if (!row) return null;
  const all = orderedEntries(row.id);
  if (forGm) {
    const active = all.find((entry) => entry.id === row.active_entry_id);
    return {
      id: row.id,
      round: row.round,
      activeEntryId: active ? active.id : null,
      entries: all.map(publicEntry),
    };
  }
  const scene = db.prepare('SELECT id FROM scenes WHERE session_id = ? AND active = 1').get(row.session_id);
  const visibleIds = scene ? visibleTokenIdSet(scene.id, userId) : new Set();
  const canSee = (entry) => visibleToPlayers(entry) && visibleIds.has(entry.tokenId);
  const shown = lastVisibleActive(all, row.active_entry_id, canSee);
  return {
    id: row.id,
    round: row.round,
    activeEntryId: shown ? shown.id : null,
    entries: all.filter(canSee).map(publicEntry),
  };
}

function tokenOnActiveScene(tokenId, sessionId) {
  return db.prepare(`
    SELECT t.id FROM tokens t JOIN scenes sc ON sc.id = t.scene_id
    WHERE t.id = ? AND sc.session_id = ? AND sc.active = 1
  `).get(tokenId, sessionId) || null;
}

function parseEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tokenId = wholeNumber(raw.tokenId, 1, Number.MAX_SAFE_INTEGER);
  const initiative = wholeNumber(raw.initiative, INITIATIVE_MIN, INITIATIVE_MAX);
  return tokenId === null || initiative === null ? null : { tokenId, initiative };
}

const INITIATIVE_ERROR = `Initiative must be a whole number from ${INITIATIVE_MIN} to ${INITIATIVE_MAX}.`;

function registerEncounterRoutes(app, deps) {
  const { requireAuth, isMember, isSessionAdmin, publish, publishToGms } = deps;

  function publishEncounter(sessionId) {
    const row = encounterRow(sessionId);
    publishToGms(sessionId, { type: 'encounter', encounter: encounterView(row, true) });
    const players = db.prepare(
      "SELECT user_id FROM session_members WHERE session_id = ? AND role != 'gm'"
    ).all(sessionId);
    for (const player of players) {
      publish(sessionId, {
        type: 'encounter',
        encounter: encounterView(row, false, player.user_id),
      }, { userIds: [player.user_id] });
    }
  }

  function memberSession(req, res) {
    const session = db.prepare('SELECT id FROM sessions WHERE id = ?').get(req.params.id);
    if (!session || !isMember(session.id, req.user.id)) {
      res.status(404).json({ error: 'Session not found.' });
      return null;
    }
    return { id: session.id, gm: isSessionAdmin(session.id, req.user.id) };
  }

  function gmSession(req, res) {
    const session = memberSession(req, res);
    if (!session) return null;
    if (!session.gm) {
      res.status(403).json({ error: 'Only a GM can run initiative.' });
      return null;
    }
    return session;
  }

  function runningEncounter(session, res) {
    const row = encounterRow(session.id);
    if (!row) res.status(404).json({ error: 'No encounter is running.' });
    return row;
  }

  app.get('/api/sessions/:id/encounter', requireAuth, (req, res) => {
    const session = memberSession(req, res);
    if (!session) return;
    res.json({ encounter: encounterView(encounterRow(session.id), session.gm, req.user.id) });
  });

  // Starting replaces any encounter already running.
  app.post('/api/sessions/:id/encounter', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const raw = req.body && req.body.entries;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ENTRIES) {
      return res.status(400).json({ error: `Send 1 to ${MAX_ENTRIES} entries.` });
    }
    const entries = raw.map(parseEntry);
    if (entries.some((entry) => !entry)) {
      return res.status(400).json({ error: `Each entry needs a tokenId. ${INITIATIVE_ERROR}` });
    }
    if (new Set(entries.map((entry) => entry.tokenId)).size !== entries.length) {
      return res.status(400).json({ error: 'Each token can be in the encounter once.' });
    }
    if (entries.some((entry) => !tokenOnActiveScene(entry.tokenId, session.id))) {
      return res.status(400).json({ error: 'Every token must be on the active scene.' });
    }
    const start = db.transaction(() => {
      db.prepare('DELETE FROM encounters WHERE session_id = ?').run(session.id);
      const encounterId = Number(db.prepare('INSERT INTO encounters (session_id) VALUES (?)').run(session.id).lastInsertRowid);
      const insert = db.prepare('INSERT INTO encounter_entries (encounter_id, token_id, initiative) VALUES (?, ?, ?)');
      for (const entry of entries) insert.run(encounterId, entry.tokenId, entry.initiative);
      const first = orderedEntries(encounterId)[0];
      db.prepare('UPDATE encounters SET active_entry_id = ? WHERE id = ?').run(first.id, encounterId);
    });
    start();
    publishEncounter(session.id);
    res.json({ encounter: encounterView(encounterRow(session.id), true) });
  });

  app.post('/api/sessions/:id/encounter/entries', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const row = runningEncounter(session, res);
    if (!row) return;
    const entry = parseEntry(req.body);
    if (!entry) return res.status(400).json({ error: `Send a tokenId. ${INITIATIVE_ERROR}` });
    if (!tokenOnActiveScene(entry.tokenId, session.id)) {
      return res.status(400).json({ error: 'That token is not on the active scene.' });
    }
    const exists = db.prepare('SELECT 1 FROM encounter_entries WHERE encounter_id = ? AND token_id = ?').get(row.id, entry.tokenId);
    if (exists) return res.status(409).json({ error: 'That token is already in the encounter.' });
    const count = db.prepare('SELECT COUNT(*) AS n FROM encounter_entries WHERE encounter_id = ?').get(row.id).n;
    if (count >= MAX_ENTRIES) return res.status(409).json({ error: `An encounter can hold ${MAX_ENTRIES} entries.` });
    db.prepare('INSERT INTO encounter_entries (encounter_id, token_id, initiative) VALUES (?, ?, ?)')
      .run(row.id, entry.tokenId, entry.initiative);
    publishEncounter(session.id);
    res.json({ encounter: encounterView(encounterRow(session.id), true) });
  });

  // A GM may set any entry; a player may set the entry for a token they own.
  app.patch('/api/sessions/:id/encounter/entries/:entryId', requireAuth, (req, res) => {
    const session = memberSession(req, res);
    if (!session) return;
    const row = runningEncounter(session, res);
    if (!row) return;
    const entry = orderedEntries(row.id).find((item) => String(item.id) === String(req.params.entryId));
    if (!entry || (!session.gm && !visibleToPlayers(entry))) {
      return res.status(404).json({ error: 'Entry not found.' });
    }
    if (!session.gm && entry.ownerUserId !== req.user.id) {
      return res.status(403).json({ error: 'You can only roll initiative for your own token.' });
    }
    const initiative = wholeNumber(req.body && req.body.initiative, INITIATIVE_MIN, INITIATIVE_MAX);
    if (initiative === null) return res.status(400).json({ error: INITIATIVE_ERROR });
    db.prepare('UPDATE encounter_entries SET initiative = ? WHERE id = ?').run(initiative, entry.id);
    publishEncounter(session.id);
    res.json({ encounter: encounterView(encounterRow(session.id), session.gm, req.user.id) });
  });

  app.delete('/api/sessions/:id/encounter/entries/:entryId', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const row = runningEncounter(session, res);
    if (!row) return;
    const removed = db.prepare('DELETE FROM encounter_entries WHERE id = ? AND encounter_id = ?').run(req.params.entryId, row.id);
    if (removed.changes === 0) return res.status(404).json({ error: 'Entry not found.' });
    publishEncounter(session.id);
    res.json({ encounter: encounterView(encounterRow(session.id), true) });
  });

  // Next turn. Passing the last entry starts the next round.
  app.post('/api/sessions/:id/encounter/next', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const row = runningEncounter(session, res);
    if (!row) return;
    const entries = orderedEntries(row.id);
    if (entries.length === 0) return res.status(409).json({ error: 'The encounter has no entries.' });
    const index = entries.findIndex((entry) => entry.id === row.active_entry_id);
    const wraps = index === entries.length - 1;
    const next = index === -1 ? entries[0] : entries[wraps ? 0 : index + 1];
    db.prepare('UPDATE encounters SET active_entry_id = ?, round = ? WHERE id = ?')
      .run(next.id, wraps ? row.round + 1 : row.round, row.id);
    publishEncounter(session.id);
    res.json({ encounter: encounterView(encounterRow(session.id), true) });
  });

  app.delete('/api/sessions/:id/encounter', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const removed = db.prepare('DELETE FROM encounters WHERE session_id = ?').run(session.id);
    if (removed.changes === 0) return res.status(404).json({ error: 'No encounter is running.' });
    publishEncounter(session.id);
    res.json({ ok: true });
  });

  return { publishEncounter };
}

module.exports = { registerEncounterRoutes };
