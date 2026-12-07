// Schema changes for databases created before a column existed. Each step is
// safe to run on every start. Works with better-sqlite3 and node:sqlite.

function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function hasTable(db, table) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
}

function migrate(db) {
  // Bumped when a password is reset so cookies issued before the reset no longer match.
  if (hasTable(db, 'users') && !hasColumn(db, 'users', 'session_generation')) {
    db.exec('ALTER TABLE users ADD COLUMN session_generation INTEGER NOT NULL DEFAULT 0');
  }

  // A session can have several GMs. Existing sessions start with their creator
  // as GM; the NOT EXISTS guard keeps a later transfer from being undone on restart.
  if (!hasColumn(db, 'session_members', 'role')) {
    db.exec("ALTER TABLE session_members ADD COLUMN role TEXT NOT NULL DEFAULT 'player'");
  }
  db.exec(`
    UPDATE session_members SET role = 'gm'
    WHERE EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.id = session_members.session_id AND s.created_by = session_members.user_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM session_members other
      WHERE other.session_id = session_members.session_id AND other.role = 'gm'
    );
  `);

  // A hidden roll is seen only by GMs until one of them reveals it.
  if (!hasColumn(db, 'session_rolls', 'hidden')) {
    db.exec('ALTER TABLE session_rolls ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  }

  // GM-only stat blocks. A token placed from one keeps its own HP, so three
  // goblins from one block are hurt separately.
  db.exec(`
    CREATE TABLE IF NOT EXISTS npcs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_npcs_session ON npcs(session_id);
  `);
  if (!hasColumn(db, 'tokens', 'npc_id')) {
    db.exec('ALTER TABLE tokens ADD COLUMN npc_id INTEGER REFERENCES npcs(id) ON DELETE SET NULL');
  }
  if (!hasColumn(db, 'tokens', 'hp_cur')) db.exec('ALTER TABLE tokens ADD COLUMN hp_cur INTEGER');
  if (!hasColumn(db, 'tokens', 'hp_max')) db.exec('ALTER TABLE tokens ADD COLUMN hp_max INTEGER');
  if (!hasColumn(db, 'tokens', 'conditions')) {
    db.exec("ALTER TABLE tokens ADD COLUMN conditions TEXT NOT NULL DEFAULT ''");
  }

  // Attack and damage rolls can name the token they were aimed at.
  if (!hasColumn(db, 'session_rolls', 'kind')) {
    db.exec("ALTER TABLE session_rolls ADD COLUMN kind TEXT NOT NULL DEFAULT 'check'");
  }
  if (!hasColumn(db, 'session_rolls', 'target_token_id')) {
    db.exec('ALTER TABLE session_rolls ADD COLUMN target_token_id INTEGER REFERENCES tokens(id) ON DELETE SET NULL');
  }
  // Set once a damage roll has been subtracted from its target, so it cannot land twice.
  if (!hasColumn(db, 'session_rolls', 'applied')) {
    db.exec('ALTER TABLE session_rolls ADD COLUMN applied INTEGER NOT NULL DEFAULT 0');
  }

  // One running encounter per session; entries follow their token.
  db.exec(`
    CREATE TABLE IF NOT EXISTS encounters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
      round INTEGER NOT NULL DEFAULT 1,
      active_entry_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS encounter_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      token_id INTEGER NOT NULL REFERENCES tokens(id) ON DELETE CASCADE,
      initiative INTEGER NOT NULL,
      UNIQUE (encounter_id, token_id)
    );
  `);

  // datetime('now') is whole seconds, so two saves in the same second stored
  // the same updated_at and If-Match could not tell them apart. Give each
  // existing row a unique sub-second value once. Later writes store
  // milliseconds (they contain a dot) and are left alone.
  if (hasTable(db, 'characters') && hasColumn(db, 'characters', 'updated_at')) {
    db.exec(`
      UPDATE characters
      SET updated_at = printf('%s.%06d', updated_at, id)
      WHERE updated_at NOT LIKE '%.%';
    `);
  }
}

module.exports = { migrate };
