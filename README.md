# Character Vault

Your sheet, your party's map, and the dice. One table.

Character Vault is a small place to play D&D together. One account holds every character you actually use. The people at your session can read a sheet. Only you can change yours.

Play at **[dnd.matthodges.uk](https://dnd.matthodges.uk)**.

## Pull up a chair

You need two different codes, and they are not interchangeable.

1. **Signup code.** One code for the whole server. Whoever runs it gives you this. It only lets you make an account (a name and a password). It is not a campaign.
2. **Invite code.** Born when someone clicks **+ New Session** in the Vault. Paste it to join that table. Nobody asks for it at signup.

You land in an empty Vault. That's the start, not a bug. Create a session and you are its GM, or join one with an invite. Joining does not make a second account.

One login can sit in several campaigns. The Vault groups your characters by session.

## What's on the table

**The sheet.** A blank one walks you through species, one of the four SRD backgrounds, and class, then ability scores — standard array, or 4d6 drop the lowest — plus the background's +2/+1 or +1 to each of its three abilities. Then species grants, class skills, languages, level 1 features, and a starting package from both the class and the background. Pick a weapon and it becomes an attack. Level up or down one level at a time, for all 12 classes in the SRD. Choices are pickers, and the note you wrote stays on that row.

Edits save themselves. Older versions stick around, and putting one back can be undone.

**What I Carry.** The bag, split into Weapons, Armor, and Other. Filter a long list, or fold a group shut.

**The session page.** The shared list: live hit points, armor class, conditions, and the dice log.

**The map.** Pins, chat, rolls, the party, initiative, and the monsters the GM brought. The GM can roll behind the screen. Players see the table, not the notes on the other side of it. The pin's owner, or the GM, can pull a pin. Cells are square. Zoom stays on the map.

**The compendium.** Spells, magic items, weapons, armor, and gear from the System Reference Document 5.2.1. Spell and item mechanics stay intact. Class tables for the level guide come from the same book. Anything that isn't in the SRD — subclasses from other books, adventure lore — you write in your own words on the sheet.

**Voice and video.** Call from the table. For a game on this hosted copy, the call stays with the app.

## Two ways it can look

**Table** is the default. **Vellum** is the other mood.

The sheet has its own switch: **Chronicle** (book pages) and **At the table** (large HP, slots, attacks, and dice). Motion eases off when your system asks for less of it.

## Bring a character with you

From a session, **Import from PDF** reads Roll20's 2024 character sheet export. The file is read in your browser. Only the parsed sheet is sent.

D&D Beyond, scans, homebrew layouts, and Roll20's 2014 template will not parse cleanly. Even on a sheet that works, spellcasting details, the long possessions table, and coins that aren't gold stay behind. Add those by hand. You'll get a warning if spellcasting was detected and skipped.

## House rules

- Each player can keep up to six characters in one session. The person running the server can change that cap.
- Forgot a password? There is no reset link. A site admin can set a new one from the admin page.
- A GM can make someone else a GM, hand the seat over, or remove a member. Removing someone deletes only their characters in that session.
- You can leave a session yourself.

## The books on the shelf

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at [dndbeyond.com/srd](https://www.dndbeyond.com/srd). The SRD 5.2.1 is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/legalcode).

Rebuild the compendium JSON from [your5e/5e-srd-markdown](https://github.com/your5e/5e-srd-markdown):

```bash
node scripts/build-srd-data.js <path-to-cloned-repo>
```

That writes `srd-spells.json`, `srd-items.json`, `srd-equipment.json`, and `srd-classes.json` into `public/data/` and `web/public/data/`.

## Run your own copy

```bash
git clone https://github.com/Nextera-Matt/dnd-character-vault.git
cd dnd-character-vault
npm install
cp .env.example .env
```

Set `SIGNUP_CODE` in `.env`, and set `SESSION_SECRET` to something you generated:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm start
```

Open `http://localhost:3000`. Sign up with your signup code, then create a session from the Vault.

Leave `TURN_SECRET`, `TURN_HOST`, and `TURN_URL` unset for local play. Calls then use a public STUN server. Set `NODE_ENV=production` only on a live server. That turns on secure cookies and hides error stack traces from browsers.

The vault, sheet, compendium, session, and table pages live in `web/` and talk to the same API. After `npm run build:web`, Express serves that export from `web/out`. If `web/out` is missing, the older pages in `public/` still work.

```bash
cd web && npm install
cd .. && npm run build:web
npm start
```

While designing, run the API and the Next app together. Next listens on port 3001 and proxies `/api` to Express on 3000.

```bash
npm start          # terminal 1
npm run dev:web    # terminal 2 — http://localhost:3001
```

<details>
<summary>Putting it on a server</summary>

The app listens on `PORT` (default 3000).

```bash
sudo mv /tmp/dnd-app /opt/dnd-app
cd /opt/dnd-app
npm install --omit=dev
cp .env.example .env
nano .env   # SIGNUP_CODE, SESSION_SECRET, NODE_ENV=production; MAX_CHARACTERS_PER_SESSION if you want a different cap
```

`npm install` includes `busboy`, which map upload and calls need. Copy a current `server.js`, `db.js`, and `table-routes.js` with the rest of the app. The call buttons have nothing to talk to without those files.

**Run it as a service.** Match `User=` in `dnd-app.service` to whoever should own the process. That user must be able to create `data.sqlite`.

```bash
sudo cp dnd-app.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dnd-app
sudo systemctl status dnd-app
```

**Before DNS is ready,** reach it through a temporary proxy path on your existing site's nginx config. See `nginx-dnd.conf.example` for the dedicated subdomain, or add a `location /vault/` block to the existing server.

**Once DNS resolves:**

```bash
sudo cp nginx-dnd.conf.example /etc/nginx/conf.d/yourdomain.conf
# strip the "listen 443 ssl" lines and the commented cert lines first, get the cert, then add them back
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d dnd.matthodges.uk
```

**Calls.** Voice and video stay on the France VPS with the app. Do not put coturn on the Canada dedicated server. Relay latency from Beauharnois makes a laggy phone call for players in the UK.

```bash
sudo apt install coturn
# Set static-auth-secret and external-ip (the France VPS public address) in coturn.conf.example, then:
sudo cp coturn.conf.example /etc/turnserver.conf
sudo systemctl enable --now coturn
```

In `.env`, set `TURN_SECRET` to that same `static-auth-secret`, and `TURN_HOST` to the VPS hostname or public address. Open UDP 3478 and UDP 49160–49200 on the firewall (nginx does not proxy them). Then restart:

```bash
sudo systemctl restart dnd-app
```

**Backups.** `data.sqlite` is the whole database. Include it in the backup that already covers `/root/backups/`.

**This hosted copy.** [dnd.matthodges.uk](https://dnd.matthodges.uk) updates from `main`: the Next export (`web/out`) and `public/sheet.html` are copied to `/opt/dnd-app`, then `dnd-app` restarts. That update does not include `server.js`, `db.js`, or `table-routes.js`. Voice and video controls are on the site; a call needs those files and `busboy` on the VPS. GitHub Actions runs `npm test` on push and pull request.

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

</details>
