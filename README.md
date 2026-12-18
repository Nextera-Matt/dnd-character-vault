<div align="center">

# 🐉 Character Vault

**Your sheet, your party's map, and the dice. One table.**

*A small, self-hosted place to play D&D together — character sheets, a live battle map, initiative, NPCs, voice and video, all in one browser tab.*

[![Play now](https://img.shields.io/badge/play-dnd.matthodges.uk-b5482f?style=for-the-badge&logo=dungeonsanddragons&logoColor=white)](https://dnd.matthodges.uk)
[![SRD 5.2.1](https://img.shields.io/badge/rules-SRD_5.2.1-8a6d3b?style=for-the-badge)](https://www.dndbeyond.com/srd)
[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](web)
[![SQLite](https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](db.js)

[Play on mine](#-play-on-mine) • [Host your own](#-host-your-own) • [Features](#-whats-on-the-table)

</div>

---

## 🎯 What this is

One account holds every character you actually use. The people at your session can read your sheet; only you can change it. The GM sees the whole table, players see their side of the screen, and everything updates live.

```
  GM ─────┐
          │      ┌─ map + scenes ─── initiative ─── NPCs (GM only)
  you ────┼─────▶│  dice log ─────── chat ───────── music
          │      └─ every sheet (each player edits only their own)
  party ──┘                 │
                            └──▶ voice + video, right from the table
```

## 🧭 Two ways in

| | 🌐 **Play on mine** | 🏠 **Host your own** |
|---|---|---|
| **Where** | [dnd.matthodges.uk](https://dnd.matthodges.uk) | Your machine or your server |
| **Setup** | None — just sign up | Node, a `.env`, and (optionally) nginx + coturn |
| **Signup code** | Ask me for it | You choose it (`SIGNUP_CODE`) |
| **Updates** | Ships from `main` automatically | You pull and restart |
| **Your data** | Lives on my VPS | Lives in your `data.sqlite` |
| **Get going** | [↓ Play on mine](#-play-on-mine) | [↓ Host your own](#-host-your-own) |

Both run exactly the same app.

## 🌐 Play on mine

1. 🔑 **Get the signup code** — get in touch through [matthodges.uk](https://matthodges.uk) and I'll send it over.
2. 📝 **Sign up** at [dnd.matthodges.uk](https://dnd.matthodges.uk) with a name and a password.
3. 🏰 **Start or join a table** — click **+ New Session** to be its GM, or paste an invite code from your GM.

You need **two different codes**, and they are not interchangeable:

| Code | Where it comes from | What it does |
|------|--------------------|--------------|
| 🔑 **Signup code** | Whoever runs the server | Lets you make an account. One code for the whole server. It is *not* a campaign. |
| ✉️ **Invite code** | Born when someone clicks **+ New Session** in the Vault | Paste it to join that table. Nobody asks for it at signup. |

You land in an empty Vault. That's the start, not a bug. Joining a session does not make a second account. One login can sit in several campaigns, and the Vault groups your characters by session.

## ✨ What's on the table

- 📜 **The sheet** — a guided build: species, one of the four SRD backgrounds, class, then ability scores (standard array, or 4d6 drop the lowest) plus the background's +2/+1 or +1 to each of its three. Species grants, class skills, languages, level 1 features, and starting gear from both class and background follow. Pick a weapon and it becomes an attack. Level up or down one step at a time for all 12 SRD classes.
- 💾 **Autosave with history** — edits save themselves, older versions stick around, and restoring one can be undone.
- 🎒 **What I Carry** — the bag, split into Weapons, Armor, and Other. Filter a long list or fold a group shut.
- ❤️ **The session page** — the shared list: live hit points, armor class, conditions, and the dice log.
- 🗺️ **The map** — square-grid scenes with tokens, pins, chat, rolls, and the party. The pin's owner or the GM can pull a pin, and zoom stays on the map.
- ⚔️ **Initiative** — one running encounter per session, highest roll first. Players never see entries for tokens on the GM layer.
- 👹 **NPCs behind the screen** — GM-only stat blocks, seeded from 300+ SRD monsters. Players only see a token's name and a rough sense of how hurt it is.
- 🎲 **Rolls behind the screen** — the GM can roll in secret. Players see the table, not the notes on the other side of it.
- 📚 **The compendium** — spells, magic items, weapons, armor, gear, and the class tables behind the level guide, all from SRD 5.2.1 with mechanics intact.
- 📞 **Voice and video** — call from the table, with background **blur** or **hide** run in the browser. On the hosted copy the call stays with the app.
- 🎵 **Table music** — the GM can play scene loops (tavern, dungeon, battle…) and an orchestral pack into the call, or their own files.

> 💡 Anything that isn't in the SRD — subclasses from other books, adventure lore — goes on the sheet in your own words.

## 🎨 Two ways it can look

| | |
|---|---|
| 🌑 **Table** | The default. |
| 📖 **Vellum** | The other mood — parchment and drifting dust. |

The sheet has its own switch too: **Chronicle** (book pages) and **At the table** (big HP, slots, attacks, and dice). Motion eases off when your system asks for less of it.

## 📥 Bring a character with you

From a session, **Import from PDF** reads Roll20's **2024** character sheet export. The file is read in your browser — only the parsed sheet is sent.

> ⚠️ D&D Beyond, scans, homebrew layouts, and Roll20's 2014 template will not parse cleanly. Even on a sheet that works, spellcasting details, the long possessions table, and coins that aren't gold stay behind — add those by hand. You'll get a warning if spellcasting was detected and skipped.

## 📏 House rules

- 👥 Each player can keep up to **six characters per session**. On your own server you can change that cap with `MAX_CHARACTERS_PER_SESSION`.
- 🔐 Forgot a password? There's no reset link — a site admin can set a new one from the admin page.
- 👑 A GM can make someone else a GM, hand the seat over, or remove a member. Removing someone deletes only their characters in that session.
- 🚪 You can leave a session yourself.

## 🏠 Host your own

Everything you need is in this repo. It runs happily on a laptop for a one-off game, or on a small VPS for a long campaign.

### 🏗️ How it fits together

```
   Browser (Next.js static export)
        │                 │                     │
        │ REST /api       │ Server-Sent Events  │ WebRTC
        ▼                 ▼                     ▼
   ┌─────────────────────────────┐        ┌───────────┐
   │  Express                    │        │  coturn   │
   │  ├─ accounts + sessions     │        │  (TURN    │
   │  ├─ sheets + history        │        │   relay)  │
   │  ├─ table, tokens, uploads  │        └───────────┘
   │  ├─ NPCs + initiative       │
   │  └─ live push to the table  │
   └──────────────┬──────────────┘
                  ▼
           SQLite (data.sqlite)
```

With `REDIS_URL` unset, one Node process serves everything. Live table updates and call rooms stay in memory and are pushed down an open SSE stream. `data.sqlite` is the whole database.

### 📋 Requirements

```
✓ Node.js 22+
✓ A signup code and session secret in .env
✓ coturn (only if you want calls to relay on a live server)
✓ Redis (optional — only if you run a second Node process on the same machine)
```

### 🚀 Run it locally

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

Open `http://localhost:3000`, sign up with the signup code you just set, then create a session from the Vault and share its invite code with your players.

> 🧪 Leave `TURN_SECRET`, `TURN_HOST`, and `TURN_URL` unset for local play — calls then use a public STUN server. Set `NODE_ENV=production` only on a live server; it turns on secure cookies and hides error stack traces from browsers.

**The new UI.** The vault, sheet, compendium, session, and table pages live in `web/` and talk to the same API. After `npm run build:web`, Express serves that export from `web/out`. If `web/out` is missing, the older pages in `public/` still work.

```bash
cd web && npm install
cd .. && npm run build:web
npm start
```

**While designing,** run the API and the Next app together. Next listens on 3001 and proxies `/api` to Express on 3000.

```bash
npm start          # terminal 1
npm run dev:web    # terminal 2 — http://localhost:3001
```

**Tests.**

```bash
npm test
```

<details>
<summary>🖥️ <b>Putting it on a server</b></summary>

<br>

The app listens on `PORT` (default 3000).

```bash
sudo mv /tmp/dnd-app /opt/dnd-app
cd /opt/dnd-app
npm install --omit=dev
cp .env.example .env
nano .env   # SIGNUP_CODE, SESSION_SECRET, NODE_ENV=production; MAX_CHARACTERS_PER_SESSION if you want a different cap
```

`npm install` includes `busboy`, which map upload and calls need.

**Run it as a service.** Match `User=` in `dnd-app.service` to whoever should own the process. That user must be able to create `data.sqlite`.

```bash
sudo cp dnd-app.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dnd-app
sudo systemctl status dnd-app
```

**One process is the default.** Leave `REDIS_URL` unset. Live updates and call rooms stay in memory, and Express still serves the pages. That is the laptop setup, and it is the right setup for a one-table VPS.

**A second process on the same machine.** Set `REDIS_URL` in `.env` (for example `redis://127.0.0.1:6379`). Both processes need that same URL. The deploy check expects the `redis` package in the server's `node_modules`, so run `npm install` there once before the next deploy even if you leave `REDIS_URL` unset. If it is set and Redis cannot be reached at startup, the process exits instead of quietly serving its own copy of the table. SQLite stays the database — Postgres is not part of this — and both processes open the same `data.sqlite` (WAL, with a 5 second busy timeout) and `data/uploads`. To add the second process, copy `dnd-app-2.service.example` to `/etc/systemd/system/dnd-app-2.service` and uncomment `127.0.0.1:3001` in `nginx-dnd.conf.example`. Do not change `dnd-app.service`; that unit stays one process. coturn is still the ceiling for how many calls can run at once. This does not move voice or video.

**Map and token files.** `GET /api/media/...` still checks that you are in the session (and a GM, for a GM-layer file) before any bytes go out. Set `MEDIA_ACCEL=1` only behind the nginx config in `nginx-dnd.conf.example`, which then sends the file from `data/uploads` through an internal location. Leave it unset on a laptop; Express sends the file itself. Do not publish `data/uploads` as a public directory.

**Before DNS is ready,** reach it through a temporary proxy path on your existing site's nginx config. See `nginx-dnd.conf.example` for the dedicated subdomain, or add a `location /vault/` block to the existing server.

**Once DNS resolves:**

```bash
sudo cp nginx-dnd.conf.example /etc/nginx/conf.d/yourdomain.conf
# strip the "listen 443 ssl" lines and the commented cert lines first, get the cert, then add them back
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d dnd.matthodges.uk
```

**Calls.** Voice and video stay on the France VPS with the app. Do not put coturn on the Canada dedicated server — relay latency from Beauharnois makes a laggy phone call for players in the UK.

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

**Backups.** `data.sqlite` is the whole database. `scripts/backup.js` takes a live-safe copy into `/root/backups/dnd-app` and keeps 14 days — see `scripts/backup-cron-setup.md` to schedule it. For one-off database jobs, see [ADMIN.md](ADMIN.md).

</details>

> 🍴 **Forking?** The `deploy` job in `.github/workflows/ci.yml` targets my VPS. Remove it, or point it at your own host and add your own `SSH_PASSWORD` secret. The test and syntax jobs work as they are.

## 🔄 How the hosted copy ships

[dnd.matthodges.uk](https://dnd.matthodges.uk) deploys itself from `main` through GitHub Actions.

```
push / pull request
     │
     ├─▶ 15 test suites (API, sheet, level up, combat, NPCs…) ─┐
     └─▶ syntax checks on the server files ────────────────────┤
                                                               ▼
                                              main only: build the Next export
                                                               │
                                                               ▼
                         copy server files to the VPS ──▶ back up the database
                                                               │
                                                               ▼
                                   swap files in, restart, check the app answers
                                         │                      │
                                       fails                   ok
                                         ▼                      ▼
                               roll back to the old files   copy web/out + sheet page
```

The server goes first: if it fails and rolls back, the new web build never ships.

## 🗂️ Structure

```
.
├── server.js               # Express app: account, session, and character routes
├── table-routes.js         # Table, map upload, and call routes
├── encounter-routes.js     # Initiative tracker
├── npc-routes.js           # GM-only NPC stat blocks
├── session-live.js         # Server-Sent Events push to the table
├── live-bus.js             # Optional Redis fan-out for those live events
├── call-rooms.js           # Call membership, in memory or a Redis hash
├── db.js, migrations.js    # SQLite schema and additive migrations
├── default-template.js     # Blank sheet used for new characters
├── character-data.js       # Shared character parsing
├── seed-caelric.js         # One-off: node seed-caelric.js <userId> <sessionId>
├── scripts/                # SRD data build, backups, server deploy
├── tests/                  # node:test suites run by CI
├── web/                    # Next.js UI (static export)
└── public/                 # Fallback static UI and SRD JSON until web/out exists
```

## 🛠️ Stack

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/Express-000000?style=for-the-badge&logo=express&logoColor=white" />
  <img src="https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" />
  <img src="https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img src="https://img.shields.io/badge/Framer_Motion-0055FF?style=for-the-badge&logo=framer&logoColor=white" />
  <img src="https://img.shields.io/badge/WebRTC-333333?style=for-the-badge&logo=webrtc&logoColor=white" />
  <img src="https://img.shields.io/badge/MediaPipe-0097A7?style=for-the-badge&logo=mediapipe&logoColor=white" />
  <img src="https://img.shields.io/badge/nginx-009639?style=for-the-badge&logo=nginx&logoColor=white" />
  <img src="https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" />
</p>

## 📚 The books on the shelf

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at [dndbeyond.com/srd](https://www.dndbeyond.com/srd). The SRD 5.2.1 is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/legalcode).

Rebuild the compendium JSON from [your5e/5e-srd-markdown](https://github.com/your5e/5e-srd-markdown):

```bash
node scripts/build-srd-data.js <path-to-cloned-repo>
```

That writes `srd-spells.json`, `srd-items.json`, `srd-equipment.json`, and `srd-classes.json` into `public/data/` and `web/public/data/`.

🎵 **Music.** Orchestral tracks by [Of Far Different Nature](https://fardifferent.carrd.co/), licensed CC BY 4.0. Scene loops are CC0 from OpenGameArt. Full credits in [`web/public/music/CREDITS.txt`](web/public/music/CREDITS.txt).

---

<div align="center">

**Made by [Matt Hodges](https://matthodges.uk)** · [Play](https://dnd.matthodges.uk) · [GitHub](https://github.com/Nextera-Matt)

*Roll for initiative.* 🎲

</div>
