// Starts the real server.js in a throwaway directory on the node:sqlite test db.
// Each test file gets its own port, database, and rate-limit memory.

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP_FILES = [
  'server.js', 'table-routes.js', 'npc-routes.js', 'encounter-routes.js', 'npc-data.js', 'migrations.js',
  'default-template.js', 'character-data.js', 'session-live.js', 'live-bus.js', 'call-rooms.js', 'public',
];

function waitForServer(url, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      fetch(url).then(() => resolve()).catch(() => {
        if (Date.now() - start > timeoutMs) reject(new Error('Server did not start in time'));
        else setTimeout(poll, 100);
      });
    })();
  });
}

// Copies the app into dir with the node:sqlite test db and the cached node_modules.
function prepareAppDir(dir) {
  const projectRoot = path.join(__dirname, '..');
  for (const f of APP_FILES) {
    fs.cpSync(path.join(projectRoot, f), path.join(dir, f), { recursive: true });
  }
  const dbTestSrc = fs.readFileSync(path.join(__dirname, 'db-test.js'), 'utf8');
  fs.writeFileSync(path.join(dir, 'db.js'), dbTestSrc
    .replace("require('../migrations')", "require('./migrations')")
    .replace(
      'module.exports = { createTestDb };',
      "module.exports = createTestDb(require('path').join(__dirname, 'test-data.sqlite'));"
    ));
  const cachedModules = path.join(__dirname, 'node_modules_cache', 'node_modules');
  if (!fs.existsSync(cachedModules)) {
    throw new Error('Test dependencies not installed — run: cd tests/node_modules_cache && npm install');
  }
  fs.symlinkSync(cachedModules, path.join(dir, 'node_modules'), 'junction');
}

async function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-app-test-'));
  prepareAppDir(dir);
  fs.writeFileSync(path.join(dir, '.env'),
    `PORT=${port}\nSIGNUP_CODE=test-signup-code\nSESSION_SECRET=test-secret-key-for-integration-tests\n`);

  const env = { ...process.env };
  delete env.REDIS_URL;
  delete env.MEDIA_ACCEL;
  const child = spawn('node', ['server.js'], { cwd: dir, env, stdio: 'pipe' });
  child.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  const base = `http://localhost:${port}`;
  await waitForServer(`${base}/api/me`);
  return {
    base,
    stop() {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function extractCookie(res) {
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

module.exports = { startServer, prepareAppDir, extractCookie };
