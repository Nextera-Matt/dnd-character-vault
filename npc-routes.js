// GM-only NPC stat blocks. Players learn about an NPC only through its tokens,
// which carry a name and a coarse HP state (see tokenJson in table-routes.js).
const db = require('./db');
const { sanitizeStatBlock } = require('./npc-data');

const MAX_NPCS_PER_SESSION = 200;

function npcJson(row) {
  let block = null;
  try {
    block = JSON.parse(row.data);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Corrupt NPC stat block', { npcId: row.id, message });
  }
  return { id: row.id, name: row.name, block, createdAt: row.created_at };
}

function registerNpcRoutes(app, deps) {
  const { requireAuth, isMember, isSessionAdmin, publishToGms } = deps;

  // Non-members get 404 so a session's existence does not leak; players get 403.
  function gmSession(req, res) {
    const session = db.prepare('SELECT id FROM sessions WHERE id = ?').get(req.params.id);
    if (!session || !isMember(session.id, req.user.id)) {
      res.status(404).json({ error: 'Session not found.' });
      return null;
    }
    if (!isSessionAdmin(session.id, req.user.id)) {
      res.status(403).json({ error: 'Only a GM can manage NPCs.' });
      return null;
    }
    return session;
  }

  function readBlock(req, res) {
    const result = sanitizeStatBlock(req.body && req.body.block);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return null;
    }
    return result.block;
  }

  app.get('/api/sessions/:id/npcs', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const rows = db.prepare('SELECT * FROM npcs WHERE session_id = ? ORDER BY name ASC, id ASC').all(session.id);
    res.json({ npcs: rows.map(npcJson) });
  });

  app.post('/api/sessions/:id/npcs', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const block = readBlock(req, res);
    if (!block) return;
    const count = db.prepare('SELECT COUNT(*) AS n FROM npcs WHERE session_id = ?').get(session.id).n;
    if (count >= MAX_NPCS_PER_SESSION) {
      return res.status(409).json({ error: `A session can hold ${MAX_NPCS_PER_SESSION} NPCs. Remove one first.` });
    }
    const info = db.prepare('INSERT INTO npcs (session_id, name, data) VALUES (?, ?, ?)')
      .run(session.id, block.name, JSON.stringify(block));
    const npc = npcJson(db.prepare('SELECT * FROM npcs WHERE id = ?').get(Number(info.lastInsertRowid)));
    publishToGms(session.id, { type: 'npc', npc });
    res.json({ npc });
  });

  app.put('/api/sessions/:id/npcs/:npcId', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const existing = db.prepare('SELECT id FROM npcs WHERE id = ? AND session_id = ?').get(req.params.npcId, session.id);
    if (!existing) return res.status(404).json({ error: 'NPC not found.' });
    const block = readBlock(req, res);
    if (!block) return;
    db.prepare('UPDATE npcs SET name = ?, data = ? WHERE id = ?').run(block.name, JSON.stringify(block), existing.id);
    const npc = npcJson(db.prepare('SELECT * FROM npcs WHERE id = ?').get(existing.id));
    publishToGms(session.id, { type: 'npc', npc });
    res.json({ npc });
  });

  app.delete('/api/sessions/:id/npcs/:npcId', requireAuth, (req, res) => {
    const session = gmSession(req, res);
    if (!session) return;
    const removed = db.prepare('DELETE FROM npcs WHERE id = ? AND session_id = ?').run(req.params.npcId, session.id);
    if (removed.changes === 0) return res.status(404).json({ error: 'NPC not found.' });
    publishToGms(session.id, { type: 'npc-removed', npcId: Number(req.params.npcId) });
    res.json({ ok: true });
  });
}

module.exports = { registerNpcRoutes };
