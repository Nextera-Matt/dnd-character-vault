// Schema changes for databases created before a column existed. Each step is
// safe to run on every start. Works with better-sqlite3 and node:sqlite.

function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function migrate(db) {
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
}

module.exports = { migrate };
