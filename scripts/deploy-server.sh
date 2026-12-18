#!/usr/bin/env bash
# Runs on the VPS as root after CI copies the server files to /opt/dnd-app/.release.
# Backs up the database, swaps the files in, and puts the old ones back if the
# app does not answer after the restart. Schema migrations only add columns,
# so the previous server still runs against a migrated database.
set -euo pipefail

APP=/opt/dnd-app
STAGE="$APP/.release"
PREVIOUS="$APP/.previous"
FILES="server.js db.js migrations.js table-routes.js npc-routes.js encounter-routes.js npc-data.js session-live.js live-bus.js call-rooms.js character-data.js default-template.js scripts/backup.js"
DEPENDENCIES="dotenv express cookie-session bcryptjs express-rate-limit better-sqlite3 busboy sanitize-html redis"

cd "$APP"

for f in $FILES; do
  node --check "$STAGE/$f"
done
for m in $DEPENDENCIES; do
  node -e "require.resolve(process.argv[1])" "$m" || { echo "Missing dependency on the server: $m" >&2; exit 1; }
done

node "$STAGE/scripts/backup.js"

rm -rf "$PREVIOUS"
mkdir -p "$PREVIOUS/scripts"
for f in $FILES; do
  if [ -f "$APP/$f" ]; then cp -p "$APP/$f" "$PREVIOUS/$f"; fi
done

mkdir -p "$APP/scripts"
for f in $FILES; do
  install -o rocky -g rocky -m 644 "$STAGE/$f" "$APP/$f"
done

PORT=$(grep -E '^PORT=' "$APP/.env" | tail -n 1 | cut -d= -f2 | tr -d '"'"'" || true)
PORT=${PORT:-3000}

healthy() {
  for _ in $(seq 1 20); do
    if node -e "fetch('http://127.0.0.1:' + process.argv[1] + '/api/me').then((r) => process.exit(r.status === 401 ? 0 : 1)).catch(() => process.exit(1))" "$PORT"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

systemctl restart dnd-app
if ! healthy; then
  echo "dnd-app did not answer after the restart. Restoring the previous server files." >&2
  journalctl -u dnd-app -n 40 --no-pager >&2 || true
  for f in $FILES; do
    if [ -f "$PREVIOUS/$f" ]; then cp -p "$PREVIOUS/$f" "$APP/$f"; else rm -f "$APP/$f"; fi
  done
  systemctl restart dnd-app
  exit 1
fi

rm -rf "$STAGE"
echo "Server files deployed."
