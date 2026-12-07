const sanitizeHtml = require('sanitize-html');
const defaultTemplate = require('./default-template');

const SANITIZE_OPTS = {
  allowedTags: ['p', 'br', 'b', 'i', 'strong', 'em'],
  allowedAttributes: {},
};

function sanitizeField(obj, key) {
  if (obj && typeof obj[key] === 'string') obj[key] = sanitizeHtml(obj[key], SANITIZE_OPTS);
}

function sanitizeCharacterData(data) {
  if (!data || typeof data !== 'object') return data;
  sanitizeField(data, 'backstoryHTML');
  sanitizeField(data, 'subtitle');
  if (Array.isArray(data.traits)) {
    data.traits.forEach((t) => { sanitizeField(t, 'title'); sanitizeField(t, 'body'); });
  }
  ['cantrips', 'prepared'].forEach((key) => {
    if (Array.isArray(data[key])) {
      data[key].forEach((s) => { sanitizeField(s, 'name'); sanitizeField(s, 'tag'); sanitizeField(s, 'info'); });
    }
  });
  if (Array.isArray(data.gear)) {
    data.gear = data.gear.map((item) => (typeof item === 'string' ? sanitizeHtml(item, SANITIZE_OPTS) : item));
  }
  return data;
}

function asNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asString(value, fallback) {
  return typeof value === 'string' ? value : fallback;
}

const CONDITIONS_MAX = 240;

function plainText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001F]/g, '').trim().slice(0, maxLen);
}

function cleanPick(item) {
  if (typeof item === 'string') {
    const name = plainText(item, 80);
    return name ? { name, gainedAt: 1 } : null;
  }
  if (!item || typeof item !== 'object') return null;
  const name = plainText(item.name, 80);
  const gained = Math.floor(Number(item.gainedAt));
  if (!name) return null;
  return { name, gainedAt: Number.isFinite(gained) && gained > 0 ? Math.min(20, gained) : 1 };
}

function cleanPickList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(cleanPick).filter(Boolean).slice(0, 40);
}

function cleanNameList(value, maxItems, maxLen) {
  if (!Array.isArray(value)) return [];
  const names = [];
  for (const item of value) {
    const name = plainText(item, maxLen);
    if (!name || names.some((existing) => existing.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
    if (names.length >= maxItems) break;
  }
  return names;
}

function sanitizeChoices(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const picks = {};
  if (source.picks && typeof source.picks === 'object' && !Array.isArray(source.picks)) {
    for (const [key, value] of Object.entries(source.picks)) {
      const safeKey = plainText(key, 40);
      if (safeKey) picks[safeKey] = cleanPickList(value);
    }
  }
  const size = plainText(source.speciesSize, 12);
  const ability = plainText(source.speciesSpellAbility, 3).toUpperCase();
  return {
    classId: plainText(source.classId, 40).toLowerCase(),
    subclass: plainText(source.subclass, 80),
    subclassGainedAt: Math.min(20, Math.max(0, Math.floor(Number(source.subclassGainedAt)) || 0)),
    species: plainText(source.species, 40).toLowerCase(),
    speciesLineage: plainText(source.speciesLineage, 40).toLowerCase(),
    speciesSize: size === 'Small' || size === 'Medium' ? size : '',
    speciesSpellAbility: ability === 'INT' || ability === 'WIS' || ability === 'CHA' ? ability : '',
    speciesFeat: plainText(source.speciesFeat, 80),
    speciesCantrip: plainText(source.speciesCantrip, 80),
    speciesSkills: cleanNameList(source.speciesSkills, 4, 40),
    speciesFeatSkills: cleanNameList(source.speciesFeatSkills, 4, 40),
    speciesGranted: source.speciesGranted === true,
    background: plainText(source.background, 40).toLowerCase(),
    backgroundTool: plainText(source.backgroundTool, 80),
    backgroundMode: source.backgroundMode === 'split' || source.backgroundMode === 'even' ? source.backgroundMode : '',
    backgroundPlusTwo: plainText(source.backgroundPlusTwo, 3).toUpperCase(),
    backgroundPlusOne: plainText(source.backgroundPlusOne, 3).toUpperCase(),
    backgroundPackage: source.backgroundPackage === 'A' || source.backgroundPackage === 'B' ? source.backgroundPackage : '',
    metamagic: cleanPickList(source.metamagic),
    fightingStyle: cleanPickList(source.fightingStyle),
    expertise: cleanPickList(source.expertise),
    invocations: cleanPickList(source.invocations),
    weaponMastery: cleanPickList(source.weaponMastery),
    picks,
  };
}

function pickArray(incoming, existing, fallback) {
  if (Array.isArray(incoming)) return incoming;
  if (Array.isArray(existing)) return existing;
  return fallback;
}

// Overlay a PUT body onto the stored character, filling any omitted keys from
// the stored blob then the blank template. A partial payload therefore cannot
// wipe skills/spells — it only changes the fields it actually sent.
function mergeCharacterData(incoming, existing) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { ok: false, error: 'Invalid character data.' };
  }
  const stored = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const base = defaultTemplate();
  const incomingVitals = incoming.vitals && typeof incoming.vitals === 'object' ? incoming.vitals : {};
  const storedVitals = stored.vitals && typeof stored.vitals === 'object' ? stored.vitals : {};
  const incomingQuad = incoming.quad && typeof incoming.quad === 'object' ? incoming.quad : {};
  const storedQuad = stored.quad && typeof stored.quad === 'object' ? stored.quad : {};

  const data = {
    ...base,
    ...stored,
    ...incoming,
    vitals: {
      ...base.vitals,
      ...storedVitals,
      ...incomingVitals,
      ac: asNumber(incomingVitals.ac ?? storedVitals.ac, base.vitals.ac),
      hpCur: asNumber(incomingVitals.hpCur ?? storedVitals.hpCur, base.vitals.hpCur),
      hpMax: asNumber(incomingVitals.hpMax ?? storedVitals.hpMax, base.vitals.hpMax),
      speed: asNumber(incomingVitals.speed ?? storedVitals.speed, base.vitals.speed),
      prof: asNumber(incomingVitals.prof ?? storedVitals.prof, base.vitals.prof),
      gold: asNumber(incomingVitals.gold ?? storedVitals.gold, base.vitals.gold),
      init: asString(incomingVitals.init ?? storedVitals.init, base.vitals.init),
      conditions: plainText(incomingVitals.conditions ?? storedVitals.conditions, CONDITIONS_MAX),
    },
    quad: {
      ...base.quad,
      ...storedQuad,
      ...incomingQuad,
      trait: asString(incomingQuad.trait ?? storedQuad.trait, ''),
      ideal: asString(incomingQuad.ideal ?? storedQuad.ideal, ''),
      bond: asString(incomingQuad.bond ?? storedQuad.bond, ''),
      flaw: asString(incomingQuad.flaw ?? storedQuad.flaw, ''),
    },
    charName: asString(incoming.charName ?? stored.charName, base.charName).slice(0, 80) || 'Unnamed',
    subtitle: asString(incoming.subtitle ?? stored.subtitle, base.subtitle),
    backstoryHTML: asString(incoming.backstoryHTML ?? stored.backstoryHTML, base.backstoryHTML),
    abilities: pickArray(incoming.abilities, stored.abilities, base.abilities),
    skills: pickArray(incoming.skills, stored.skills, base.skills),
    languages: pickArray(incoming.languages, stored.languages, base.languages),
    traits: pickArray(incoming.traits, stored.traits, base.traits),
    slots: incoming.slots !== undefined ? incoming.slots : (stored.slots !== undefined ? stored.slots : base.slots),
    attacks: pickArray(incoming.attacks, stored.attacks, base.attacks),
    cantrips: pickArray(incoming.cantrips, stored.cantrips, base.cantrips),
    prepared: pickArray(incoming.prepared, stored.prepared, base.prepared),
    gear: pickArray(incoming.gear, stored.gear, base.gear),
  };
  if (incoming.choices !== undefined || stored.choices !== undefined) {
    data.choices = sanitizeChoices(incoming.choices !== undefined ? incoming.choices : stored.choices);
  }

  return { ok: true, data: sanitizeCharacterData(data) };
}

const COMBAT_FIELDS = ['hpChange', 'hpCur', 'tempHp', 'conditions', 'slotsUsed', 'usesUsed', 'spellFreeUsed'];
const MAX_USE_KEYS = 20;

function wholeNumber(value, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

function plainRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function slotTiers(slots) {
  if (Array.isArray(slots)) return slots.map((tier) => ({ ...tier }));
  const old = plainRecord(slots) || {};
  return [{ level: 1, total: asNumber(old.total, 0), used: asNumber(old.used, 0) }];
}

// Combat state anyone running the fight may change: HP, temp HP, conditions,
// and spent slots and uses. Everything else on the sheet stays owner-only.
// hpChange is signed: damage comes off temp HP first, healing stops at max.
// Returns { ok, data, changes } where changes are short phrases for the log.
function applyCombatEdit(stored, body) {
  const edit = plainRecord(body);
  if (!edit) return { ok: false, error: 'Send the combat fields to change.' };
  const unknown = Object.keys(edit).filter((key) => !COMBAT_FIELDS.includes(key));
  if (unknown.length) return { ok: false, error: `Only combat fields can change here: ${unknown.join(', ')}.` };
  if (!COMBAT_FIELDS.some((key) => hasOwnField(edit, key))) return { ok: false, error: 'No combat fields to update.' };
  if (hasOwnField(edit, 'hpChange') && hasOwnField(edit, 'hpCur')) {
    return { ok: false, error: 'Send hpChange or hpCur, not both.' };
  }

  const data = JSON.parse(JSON.stringify(stored));
  const vitals = data.vitals;
  const hpMax = Math.max(0, asNumber(vitals.hpMax, 0));
  const changes = [];

  if (hasOwnField(edit, 'hpChange')) {
    const amount = wholeNumber(edit.hpChange, -9999, 9999);
    if (amount === null || amount === 0) return { ok: false, error: 'hpChange must be a non-zero whole number.' };
    const hpCur = asNumber(vitals.hpCur, 0);
    if (amount < 0) {
      const damage = -amount;
      const temp = Math.max(0, asNumber(vitals.tempHp, 0));
      const absorbed = Math.min(temp, damage);
      vitals.tempHp = temp - absorbed;
      vitals.hpCur = Math.max(0, hpCur - (damage - absorbed));
      changes.push(`took ${damage}`);
    } else {
      vitals.hpCur = Math.min(hpMax, Math.max(0, hpCur) + amount);
      changes.push(`healed ${amount}`);
    }
  }
  if (hasOwnField(edit, 'hpCur')) {
    const hpCur = wholeNumber(edit.hpCur, 0, 9999);
    if (hpCur === null) return { ok: false, error: 'hpCur must be a whole number from 0 to 9999.' };
    vitals.hpCur = Math.min(hpMax, hpCur);
    changes.push('HP set');
  }
  if (hasOwnField(edit, 'tempHp')) {
    const tempHp = wholeNumber(edit.tempHp, 0, 999);
    if (tempHp === null) return { ok: false, error: 'tempHp must be a whole number from 0 to 999.' };
    vitals.tempHp = tempHp;
    changes.push(`temp HP ${tempHp}`);
  }
  if (hasOwnField(edit, 'conditions')) {
    if (typeof edit.conditions !== 'string') return { ok: false, error: 'Conditions must be text.' };
    vitals.conditions = plainText(edit.conditions, CONDITIONS_MAX);
    changes.push(vitals.conditions ? `conditions: ${vitals.conditions}` : 'conditions cleared');
  }
  if (hasOwnField(edit, 'slotsUsed')) {
    const wanted = plainRecord(edit.slotsUsed);
    if (!wanted) return { ok: false, error: 'slotsUsed must map a slot level to the number spent.' };
    const tiers = slotTiers(data.slots);
    for (const [levelKey, value] of Object.entries(wanted)) {
      const tier = tiers.find((item) => String(item.level) === levelKey);
      if (!tier) return { ok: false, error: `This sheet has no level ${plainText(levelKey, 4)} slots.` };
      const used = wholeNumber(value, 0, Math.max(0, asNumber(tier.total, 0)));
      if (used === null) return { ok: false, error: `Level ${tier.level} slots spent must be from 0 to ${tier.total}.` };
      tier.used = used;
      changes.push(`level ${tier.level} slots ${used}/${tier.total} spent`);
    }
    data.slots = tiers;
  }
  if (hasOwnField(edit, 'usesUsed')) {
    const wanted = plainRecord(edit.usesUsed);
    if (!wanted) return { ok: false, error: 'usesUsed must map a feature name to the uses spent.' };
    const entries = Object.entries(wanted);
    if (entries.length > MAX_USE_KEYS) return { ok: false, error: `Send at most ${MAX_USE_KEYS} features at once.` };
    const used = { ...(plainRecord(vitals.resourcesUsed) || {}) };
    for (const [rawName, value] of entries) {
      const name = plainText(rawName, 40);
      const count = wholeNumber(value, 0, 99);
      if (!name || count === null) return { ok: false, error: 'Feature uses must be whole numbers from 0 to 99.' };
      used[name] = count;
      changes.push(`${name} ${count} spent`);
    }
    vitals.resourcesUsed = used;
  }
  if (hasOwnField(edit, 'spellFreeUsed')) {
    const wanted = plainRecord(edit.spellFreeUsed);
    if (!wanted) return { ok: false, error: 'spellFreeUsed must map a spell name to the free uses spent.' };
    const prepared = Array.isArray(data.prepared) ? data.prepared : [];
    for (const [rawName, value] of Object.entries(wanted)) {
      const card = prepared.find((spell) => spell && spell.name === rawName && asNumber(spell.free, 0) > 0);
      if (!card) return { ok: false, error: `This sheet has no free uses of ${plainText(rawName, 60)}.` };
      const used = wholeNumber(value, 0, asNumber(card.free, 0));
      if (used === null) return { ok: false, error: `Free uses of ${card.name} must be from 0 to ${card.free}.` };
      card.freeUsed = used;
      changes.push(`${card.name} free use ${used}/${card.free} spent`);
    }
  }
  return { ok: true, data, changes };
}

// Free uses per prepared spell, for live updates to an open sheet.
function spellFreeUses(data) {
  const out = {};
  for (const spell of (data && Array.isArray(data.prepared) ? data.prepared : [])) {
    if (spell && spell.name && asNumber(spell.free, 0) > 0) out[spell.name] = asNumber(spell.freeUsed, 0);
  }
  return out;
}

function hasOwnField(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function parseStoredCharacter(raw, id) {
  try {
    const parsed = JSON.parse(raw);
    const merged = mergeCharacterData(parsed, null);
    if (!merged.ok) throw new Error(merged.error);
    return merged.data;
  } catch (err) {
    console.error('Corrupt character JSON', { id, message: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

module.exports = {
  mergeCharacterData,
  applyCombatEdit,
  spellFreeUses,
  sanitizeCharacterData,
  parseStoredCharacter,
  plainText,
  CONDITIONS_MAX,
};
