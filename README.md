# Character Vault

Next.js UI in `web/`, Express API, SQLite (`better-sqlite3`). One account holds your characters across sessions. Everyone in a session can view a sheet; only the owner can edit it. Older `public/*.html` pages still work if `web/out` has not been built.

## Accounts and sessions

Two codes. They are not the same thing.

- **Signup code** (`SIGNUP_CODE` in `.env`) is one code for the whole server. It only decides who can create an account. It is not a campaign code.
- **Session invite code** is created when you click "+ New Session" in the Vault. An existing account enters it there to join that campaign. It is never asked at signup.

Get the signup code from whoever runs the server, create an account (name and password, hashed with bcrypt), and you land in an empty Vault. Enter an invite code, or create a session and become its admin. Joining a session does not create a second account.

One account can belong to several sessions. The Vault lists characters grouped by session. The session admin can regenerate the invite code, remove a member (that deletes only their characters in this session), delete any character in the session, or delete the session.

Failed logins and signups are rate-limited. There is no player password reset: a site admin can reset one from the admin page, or you can update `password_hash` in the database. Edits autosave, keep throttled version history (a restore can be undone), and send `If-Match` so a stale save does not overwrite a newer one.

Each player can have at most `MAX_CHARACTERS_PER_SESSION` characters in one session (default 6, set in `.env`). The server enforces the cap.

## Character sheet

A blank sheet starts with species, then class, then ability scores (standard array or 4d6 drop lowest), species grants, class skills, languages, level 1 features, and one starting package or the gold pile. A chosen weapon becomes an attack. Filled sheets, including Caelric, skip the creator and use the class-generic level guide.

Level up or down one level at a time for all 12 SRD classes. Choices are pickers, and the note for a choice stays in that row. One ability increase is recorded per level. Accepting it again does not change the scores unless you apply another increase.

What I Carry groups the bag into Weapons, Armor, and Other gear. Filter a long list, or collapse a group.

## Compendium

`/compendium/` is spells, magic items, weapons, armor, and gear from SRD 5.2.1, CC-BY-4.0. Spells and magic items keep their mechanics. Weapons, armor, and gear are separate entries (damage, mastery, AC, cost, weight, description). Class tables for the level guide come from the same SRD. Non-SRD subclasses, splatbook spells and items, and adventure lore are not included; write those in your own words in the free-text fields.

Rebuild the JSON from [your5e/5e-srd-markdown](https://github.com/your5e/5e-srd-markdown): `node scripts/build-srd-data.js <path-to-cloned-repo>`. That writes `srd-spells.json`, `srd-items.json`, `srd-equipment.json`, and `srd-classes.json` into `public/data/` and `web/public/data/`.

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Table

The session page is the shared list: live HP, AC, conditions, and the dice log. The table is that session's map: pins, chat, rolls, and the party. The pin's owner, or the session admin, can remove a pin. Square count is how many squares span the width. Cells are square. Default is 70 (10 is large cells, 100 is small). Zoom stays on the map. There is no initiative tracker. Rolls are shared with the session; there is no hidden DM roll.

## Themes

Table (the default) and Vellum. The sheet has a separate layout switch: Chronicle (book pages) and At the table (large HP, slots, attacks, dice). Veil motion follows `prefers-reduced-motion`. Old `*.html` bookmarks redirect to the new paths. The fallback HTML pages are not the current theme list.

## What's in the repo

```
server.js               Express app: account, session, and character routes
table-routes.js         Table, map upload, and call routes
db.js                   SQLite schema
default-template.js     Blank sheet used for new characters
character-data.js       Shared character parsing
seed-caelric.js         One-off: node seed-caelric.js <userId> <sessionId>
web/                    Next.js UI
public/                 Fallback static UI and SRD JSON until web/out exists
```

## Run your own copy

```bash
git clone https://github.com/Nextera-Matt/dnd-character-vault.git
cd dnd-character-vault
npm install
cp .env.example .env
```

Edit `.env`. Set `SIGNUP_CODE`, and set `SESSION_SECRET` to a generated value:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm start
```

Open `http://localhost:3000`. Sign up with your `SIGNUP_CODE`, then create a session from the Vault. You are its admin.

Leave `TURN_SECRET`, `TURN_HOST`, and `TURN_URL` unset for local play. Calls then use a public STUN server. Set `NODE_ENV=production` only on a live server: that turns on Secure cookies and hides error stack traces from clients.

### Next.js UI

The vault, sheet, compendium, session, and table pages live in `web/` and use the same Express API (same cookies, same `/api` routes). After `npm run build:web`, Express serves the static export from `web/out`. If that folder is missing, the older `public/*.html` pages still work.

```bash
cd web && npm install
cd .. && npm run build:web
npm start
```

While designing, run the API and Next together. Next listens on 3001 and proxies `/api` to Express on 3000:

```bash
npm start          # terminal 1
npm run dev:web    # terminal 2 — http://localhost:3001
```

## Running it on a server

The app listens on `PORT` (default 3000). First-time setup:

```bash
sudo mv /tmp/dnd-app /opt/dnd-app
cd /opt/dnd-app
npm install --omit=dev
cp .env.example .env
nano .env   # set SIGNUP_CODE, SESSION_SECRET, NODE_ENV=production; adjust MAX_CHARACTERS_PER_SESSION if you want
```

`npm install` includes `busboy`, which map upload and calls need. Copy a current `server.js`, `db.js`, and `table-routes.js` with the rest of the app. The call buttons in the UI have nothing to talk to without those files.

**Run it as a service:**

```bash
sudo cp dnd-app.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dnd-app
sudo systemctl status dnd-app
```

Match the `User=` line in `dnd-app.service` to whoever should own the process. Check who owns `/opt/dnd-app` and adjust if needed. The service runs as that user and must be able to create `data.sqlite`.

**Before DNS is ready**, reach it through a temporary proxy path on your existing site's nginx config (see `nginx-dnd.conf.example` for the dedicated subdomain, or add a `location /vault/` block to the existing server).

**Once DNS resolves:**

```bash
sudo cp nginx-dnd.conf.example /etc/nginx/conf.d/yourdomain.conf
# strip the "listen 443 ssl" lines and the commented cert lines first, get the cert, then add them back:
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d dnd.matthodges.uk
```

### Calls

Voice and video stay on the France VPS with the app. Do not put coturn on the Canada dedicated server. Relay latency from Beauharnois makes a laggy phone call for players in the UK.

```bash
sudo apt install coturn
# Set static-auth-secret and external-ip (the France VPS public address) in coturn.conf.example, then:
sudo cp coturn.conf.example /etc/turnserver.conf
sudo systemctl enable --now coturn
```

In `.env`, set `TURN_SECRET` to that same `static-auth-secret`, and `TURN_HOST` to the VPS hostname or public address. Open UDP 3478 and UDP 49160–49200 on the firewall (nginx does not proxy them). Then restart the app:

```bash
sudo systemctl restart dnd-app
```

## Importing a character

From a session page, Import from PDF reads Roll20's 2024 character sheet PDF export (`sheet_shortname=dnd2024byroll20`). Parsing stays in the browser (PDF.js). Only the parsed result is sent. D&D Beyond, homebrew sheets, scans, and Roll20's 2014 template will not parse correctly.

Even on a supported sheet, these do not come across: spellcasting details (a warning if they are detected), the detailed possessions table (only the simple Equipment list), and non-gold currency (only GP). Add those by hand.

## Backups

`data.sqlite` is the whole database. Include it in the backup that already covers `/root/backups/`.

## This hosted copy

[dnd.matthodges.uk](https://dnd.matthodges.uk) updates from `main`: the Next export (`web/out`) and `public/sheet.html` are copied to `/opt/dnd-app`, then `dnd-app` restarts. That update does not include `server.js`, `db.js`, or `table-routes.js`. Voice and video controls are on the site; a call needs those files and `busboy` on the VPS. GitHub Actions runs `npm test` on push and pull request.

## Known limits

- No player-facing password reset (a site admin can reset from the admin page)
- A session admin cannot demote themselves or hand admin to someone else
- No initiative tracker, and no hidden DM rolls
- A player cannot leave a session; an admin has to remove them
