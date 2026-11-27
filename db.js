const Database = require('better-sqlite3');
const path = require('path');
const { migrate } = require('./migrations');

const db = new Database(process.env.SQLITE_PATH || path.join(__dirname, 'data.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Role-based site admin — replaces the old "whoever's display_name matches
// SITE_ADMIN_NAME" check, which had a real flaw: if that account were ever
// deleted, the next person to sign up with that exact name would silently
// become site admin. A role column tied to a specific user's id can't be
// re-acquired that way. ALTER TABLE ADD COLUMN has no "IF NOT EXISTS" in
// SQLite, so check the schema first — this needs to run safely every time
// the app starts, not just on a fresh database.
const userColumns = db.prepare("PRAGMA table_info(users)").all();
if (!userColumns.some(c => c.name === 'role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'player'");
}

// One-time bootstrap: if no one holds the site_admin role yet (either a
// fresh install, or the first run after this migration), and the old
// SITE_ADMIN_NAME env var is still set, promote whichever account currently
// matches it — preserves whoever was already the de facto admin, so this
// transition doesn't lock anyone out. After this runs once, the role column
// is the only thing that matters; SITE_ADMIN_NAME becomes inert.
{
  const hasAdmin = db.prepare("SELECT 1 FROM users WHERE role = 'site_admin'").get();
  if (!hasAdmin && process.env.SITE_ADMIN_NAME) {
    const candidate = db.prepare('SELECT id FROM users WHERE display_name = ?').get(process.env.SITE_ADMIN_NAME);
    if (candidate) {
      db.prepare("UPDATE users SET role = 'site_admin' WHERE id = ?").run(candidate.id);
      console.log(`One-time migration: promoted "${process.env.SITE_ADMIN_NAME}" to site_admin role.`);
    }
  }
}

db.exec(`

-- A session is one campaign/table (e.g. "Curse of Strahd -- Tuesdays").
-- created_by is nullable so a bootstrap session can exist before any user
-- account does; the first person who joins it becomes its admin.
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS session_members (
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (session_id, user_id)
);

-- A character is owned by one player's vault, but lives inside one session.
-- Visible (read-only) to every member of that session; editable only by owner.
CREATE TABLE IF NOT EXISTS characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'New Character',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_characters_user ON characters(user_id);
CREATE INDEX IF NOT EXISTS idx_characters_session ON characters(session_id);
CREATE INDEX IF NOT EXISTS idx_session_members_user ON session_members(user_id);

-- Snapshots of a character's data over time, for undo/version history.
-- NOT written on every save (the app autosaves on every keystroke — that
-- would create hundreds of near-identical rows per editing session).
-- Only snapshotted when the most recent existing version is more than
-- VERSION_SNAPSHOT_MIN_GAP_MINUTES old (see server.js), so this captures
-- meaningful checkpoints over a session rather than noise.
CREATE TABLE IF NOT EXISTS character_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  saved_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_character_versions_char ON character_versions(character_id);

-- Announced dice rolls for a session. The roller computes the result in the
-- browser (same as the local tray) and the server stores what was announced
-- so the rest of the table, including people who join late, see one log.
CREATE TABLE IF NOT EXISTS session_rolls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
  label TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  applied INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_session_rolls_session ON session_rolls(session_id, id);

-- Table chat. Rolls stay in session_rolls; this is only spoken messages.
CREATE TABLE IF NOT EXISTS session_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_session_messages_session ON session_messages(session_id, id);

-- A scene is one map on a session's table. Exactly one scene per session
-- should be active; players only receive that scene.
CREATE TABLE IF NOT EXISTS scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0,
  grid_size INTEGER NOT NULL DEFAULT 70,
  grid_offset_x INTEGER NOT NULL DEFAULT 0,
  grid_offset_y INTEGER NOT NULL DEFAULT 0,
  lighting TEXT NOT NULL DEFAULT 'day',
  map_path TEXT,
  map_mime TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scenes_session ON scenes(session_id);

-- Tokens sit on a scene. layer 'gm' is hidden from players. character_id
-- and owner_user_id are nullable so an NPC token can outlive both.
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#d4a054',
  x REAL NOT NULL,
  y REAL NOT NULL,
  size REAL NOT NULL DEFAULT 1,
  layer TEXT NOT NULL DEFAULT 'player',
  vision TEXT NOT NULL DEFAULT 'none',
  vision_radius REAL NOT NULL DEFAULT 0,
  light_bright REAL NOT NULL DEFAULT 0,
  light_dim REAL NOT NULL DEFAULT 0,
  image_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tokens_scene ON tokens(scene_id);

CREATE TABLE IF NOT EXISTS walls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  x1 REAL NOT NULL,
  y1 REAL NOT NULL,
  x2 REAL NOT NULL,
  y2 REAL NOT NULL,
  door INTEGER NOT NULL DEFAULT 0,
  open INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_walls_scene ON walls(scene_id);

-- points is a JSON array of [x, y] pairs.
CREATE TABLE IF NOT EXISTS drawings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  layer TEXT NOT NULL,
  color TEXT NOT NULL,
  width REAL NOT NULL DEFAULT 2,
  points TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drawings_scene ON drawings(scene_id);

-- polygon is a JSON array of [x, y] pairs revealing fog for the scene.
CREATE TABLE IF NOT EXISTS fog_reveals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  polygon TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fog_reveals_scene ON fog_reveals(scene_id);

-- audience is 'session' (everyone), 'gm' (admin only), or 'selected'
-- (admin plus rows in handout_viewers).
CREATE TABLE IF NOT EXISTS handouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'gm',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_handouts_session ON handouts(session_id);

CREATE TABLE IF NOT EXISTS handout_viewers (
  handout_id INTEGER NOT NULL REFERENCES handouts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (handout_id, user_id)
);
`);

migrate(db);

module.exports = db;
