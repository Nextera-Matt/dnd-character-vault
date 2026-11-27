// Validates a GM's NPC stat block. Shape matches scripts/srd-monsters.js, so
// an SRD monster can be stored as-is or edited first. Unknown fields drop.
const { plainText } = require('./character-data');

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ENTRY_LISTS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendary'];
const MAX_ENTRIES = 30;
const MAX_ENTRY_TEXT = 1200;
const MAX_STORED_BYTES = 24_000;

function wholeNumber(value, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function cleanDice(value) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, '') : '';
  return /^[0-9d+-]{1,40}$/i.test(text) ? text : '';
}

function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const entry = { name: plainText(raw.name, 80), text: plainText(raw.text, MAX_ENTRY_TEXT) };
  if (!entry.name && !entry.text) return null;
  const toHit = wholeNumber(raw.toHit, -20, 40);
  if (toHit !== null) entry.toHit = toHit;
  const damage = cleanDice(raw.damage);
  if (damage) {
    entry.damage = damage;
    entry.damageType = plainText(raw.damageType, 20);
  }
  return entry;
}

function cleanAbilities(raw, min, max, fallback) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const key of ABILITIES) {
    const value = wholeNumber(source[key], min, max);
    if (value === null && fallback === null) return null;
    out[key] = value === null ? fallback : value;
  }
  return out;
}

// Returns { ok, block } or { ok: false, error } with a message safe to show.
function sanitizeStatBlock(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Send the stat block as an object.' };
  }
  const name = plainText(raw.name, 80);
  if (!name) return { ok: false, error: 'An NPC needs a name.' };
  const ac = wholeNumber(raw.ac, 0, 40);
  if (ac === null) return { ok: false, error: 'AC must be a whole number from 0 to 40.' };
  const hp = wholeNumber(raw.hp, 1, 9999);
  if (hp === null) return { ok: false, error: 'HP must be a whole number from 1 to 9999.' };

  const block = {
    name,
    meta: plainText(raw.meta, 120),
    ac,
    hp,
    hpDice: cleanDice(raw.hpDice),
    speed: plainText(raw.speed, 120),
    initiative: wholeNumber(raw.initiative, -10, 30) ?? 0,
    abilities: cleanAbilities(raw.abilities, 1, 30, 10),
    saves: cleanAbilities(raw.saves, -10, 30, null),
    skills: plainText(raw.skills, 200),
    senses: plainText(raw.senses, 200),
    darkvision: wholeNumber(raw.darkvision, 0, 600) ?? 0,
    languages: plainText(raw.languages, 200),
    cr: plainText(raw.cr, 8),
  };
  for (const list of ENTRY_LISTS) {
    const source = Array.isArray(raw[list]) ? raw[list] : [];
    if (source.length > MAX_ENTRIES) return { ok: false, error: `Keep ${list} to ${MAX_ENTRIES} entries.` };
    block[list] = source.map(cleanEntry).filter(Boolean);
  }
  if (JSON.stringify(block).length > MAX_STORED_BYTES) {
    return { ok: false, error: 'That stat block is too long.' };
  }
  return { ok: true, block };
}

// What players may know about an NPC's health: no numbers.
function hpState(hpCur, hpMax) {
  if (!Number.isFinite(hpMax) || hpMax <= 0 || !Number.isFinite(hpCur)) return null;
  if (hpCur <= 0) return 'down';
  if (hpCur * 2 <= hpMax) return 'bloodied';
  if (hpCur < hpMax) return 'hurt';
  return 'unhurt';
}

module.exports = { sanitizeStatBlock, hpState };
