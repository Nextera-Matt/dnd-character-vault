// Upgrading a database made before session roles and hidden rolls existed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { migrate } = require('../migrations');

function oldDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL);
    CREATE TABLE sessions (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_by INTEGER);
    CREATE TABLE session_members (session_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (session_id, user_id));
    CREATE TABLE session_rolls (id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL, total INTEGER NOT NULL);
    INSERT INTO users (id, display_name) VALUES (1, 'Matt'), (2, 'Ana'), (3, 'Kit');
    INSERT INTO sessions (id, name, created_by) VALUES (10, 'Tuesday', 1), (11, 'Orphan', NULL);
    INSERT INTO session_members (session_id, user_id) VALUES (10, 1), (10, 2), (11, 3);
    INSERT INTO session_rolls (id, session_id, total) VALUES (1, 10, 12);
  `);
  return db;
}

function roles(db, sessionId) {
  return Object.fromEntries(
    db.prepare('SELECT user_id, role FROM session_members WHERE session_id = ? ORDER BY user_id').all(sessionId)
      .map((r) => [r.user_id, r.role]),
  );
}

test('the session creator becomes GM and everyone else a player', () => {
  const db = oldDatabase();
  migrate(db);
  assert.deepEqual(roles(db, 10), { 1: 'gm', 2: 'player' });
  assert.deepEqual(roles(db, 11), { 3: 'player' });
  assert.equal(db.prepare('SELECT hidden FROM session_rolls WHERE id = 1').get().hidden, 0);
});

test('running again after a transfer keeps the new GM', () => {
  const db = oldDatabase();
  migrate(db);
  db.exec("UPDATE session_members SET role = 'gm' WHERE session_id = 10 AND user_id = 2");
  db.exec("UPDATE session_members SET role = 'player' WHERE session_id = 10 AND user_id = 1");
  migrate(db);
  assert.deepEqual(roles(db, 10), { 1: 'player', 2: 'gm' });
});
