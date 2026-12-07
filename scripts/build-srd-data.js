// Parses the SRD 5.2.1 markdown files (sourced from your5e/5e-srd-markdown,
// itself a faithful conversion of Wizards' official SRD 5.2.1, released under
// CC-BY-4.0) into clean JSON the app can search over.
//
// This work includes material from the System Reference Document 5.2.1
// ("SRD 5.2.1") by Wizards of the Coast LLC, available at
// https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
// Creative Commons Attribution 4.0 International License, available at
// https://creativecommons.org/licenses/by/4.0/legalcode.
//
// Run with: node scripts/build-srd-data.js <path-to-cloned-5e-srd-markdown-repo>

const fs = require('fs');
const path = require('path');

const srcRoot = process.argv[2];
if (!srcRoot) {
  console.error('Usage: node scripts/build-srd-data.js <path-to-5e-srd-markdown-repo>');
  process.exit(1);
}

function readAllMd(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...readAllMd(full));
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

function parseSpell(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split('\n');
  const name = lines[0].replace(/^#\s*/, '').trim();

  const subtitleLine = lines.find(l => l.startsWith('_') && !l.includes('**'));
  const subtitle = subtitleLine ? subtitleLine.replace(/^_|_$/g, '').trim() : '';

  // Two distinct formats in the source:
  //   Leveled spells: "Level 3 Evocation (Sorcerer, Wizard)"
  //   Cantrips:        "Evocation Cantrip (Sorcerer, Wizard)"  <- school comes FIRST
  const classesMatch = subtitle.match(/\(([^)]+)\)\s*$/);
  const classes = classesMatch ? classesMatch[1].split(',').map(s => s.trim()) : [];
  const withoutClasses = subtitle.replace(/\([^)]+\)\s*$/, '').trim();

  let level, school;
  if (/Cantrip/i.test(withoutClasses)) {
    level = 0;
    school = withoutClasses.replace(/Cantrip/i, '').trim();
  } else {
    const levelMatch = withoutClasses.match(/^Level (\d+)\s*(.*)$/i);
    level = levelMatch ? Number(levelMatch[1]) : null;
    school = levelMatch ? levelMatch[2].trim() : withoutClasses;
  }

  const field = (label) => {
    const l = lines.find(l => l.includes(`**${label}:**`));
    return l ? l.split(`**${label}:**`)[1].trim() : '';
  };

  const bodyStartIdx = lines.findIndex(l => l.startsWith('- **Duration:**')) + 1;
  const body = lines.slice(bodyStartIdx).join('\n').trim();

  return {
    name, level, school, classes,
    castingTime: field('Casting Time'),
    range: field('Range'),
    components: field('Components'),
    duration: field('Duration'),
    description: body,
  };
}

// Finds the first comma NOT nested inside parentheses — needed because both
// the type and rarity portions of a subtitle can contain their own internal
// commas within parens (e.g. a weapon-type list, or a class-restriction list).
function splitTopLevelComma(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') depth--;
    else if (str[i] === ',' && depth === 0) return i;
  }
  return -1;
}

function parseMagicItem(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split('\n');
  const name = lines[0].replace(/^#\s*/, '').trim();
  const subtitleLine = lines.find(l => l.startsWith('_'));
  const subtitle = subtitleLine ? subtitleLine.replace(/^_|_$/g, '').trim() : '';

  const splitIdx = splitTopLevelComma(subtitle);
  const type = splitIdx >= 0 ? subtitle.slice(0, splitIdx).trim() : subtitle;
  const rest = splitIdx >= 0 ? subtitle.slice(splitIdx + 1).trim() : '';

  const requiresAttunement = /attunement/i.test(subtitle);
  const rarity = rest.replace(/\s*\(requires attunement[^)]*\)/gi, '').trim();

  const bodyStartIdx = lines.findIndex(l => l.startsWith('_')) + 1;
  const description = lines.slice(bodyStartIdx).join('\n').trim();

  return { name, type, rarity, requiresAttunement, description };
}

const spellsDir = path.join(srcRoot, 'dnd/521/markdown/Spells');
const itemsDir = path.join(srcRoot, 'dnd/521/markdown/Magic Items');

const spells = readAllMd(spellsDir)
  .filter(f => path.basename(f) !== 'Spells.md')
  .map(parseSpell)
  .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
const RARITY_WORDS = /\b(Common|Uncommon|Rare|Very Rare|Legendary|Artifact|Varies)\b/i;
const items = readAllMd(itemsDir)
  .map(parseMagicItem)
  .filter(item => RARITY_WORDS.test(item.type + ' ' + item.rarity))
  .sort((a, b) => a.name.localeCompare(b.name));

const { parseMonster } = require('./srd-monsters');
const monstersDir = path.join(srcRoot, 'dnd/521/markdown/Monsters');
const monsters = readAllMd(monstersDir)
  .map((file) => parseMonster(fs.readFileSync(file, 'utf8')))
  .filter((monster) => monster.name && monster.actions.length)
  .sort((a, b) => a.name.localeCompare(b.name));
const goblinBoss = monsters.find((monster) => monster.name === 'Goblin Boss');
if (!goblinBoss || goblinBoss.ac !== 17 || goblinBoss.hp !== 21 || goblinBoss.actions[1].damage !== '1d6+2') {
  throw new Error('Goblin Boss did not parse into the expected stat block.');
}

const { parseClasses } = require('./srd-extract');
const { readBackgrounds, readGlossary, readSpecies } = require('./srd-rules');
const extracted = parseClasses(srcRoot);
const catalog = {
  classes: extracted.classes,
  feats: extracted.feats,
  fightingStyles: extracted.fightingStyles,
  weapons: extracted.weapons,
};

const sorcerer = extracted.classes.find((entry) => entry.id === 'sorcerer');
const at = (level) => sorcerer.levels.find((row) => row.level === level);
const level3 = at(3);
const level4 = at(4);
const slot = (row, spellLevel) => (row.slots.find((tier) => tier.level === spellLevel) || {}).total || 0;
if (!level3 || level3.cantrips !== 4 || level3.prepared !== 6 || slot(level3, 1) !== 4 || slot(level3, 2) !== 2) {
  throw new Error('Sorcerer level 3 table did not match 4 cantrips, 6 prepared, slots 4 and 2.');
}
if (!level4 || level4.cantrips !== 5 || level4.prepared !== 7 || level4.proficiency !== 2 || slot(level4, 1) !== 4 || slot(level4, 2) !== 3 || level4.resources['Sorcery Points'] !== '4') {
  throw new Error('Sorcerer level 4 table did not match 5 cantrips, 7 prepared, slots 4 and 3, proficiency 2, 4 sorcery points.');
}
const twinned = (sorcerer.choices.find((choice) => choice.id === 'metamagic').options || []).find((option) => option.name === 'Twinned Spell');
if (!twinned || !/effective level by 1/i.test(twinned.detail)) {
  throw new Error('Twinned Spell detail is not the 2024 effective-level rule.');
}
if (!extracted.equipment.some((entry) => entry.kind === 'weapon' && entry.name === 'Dagger')) {
  throw new Error('Equipment is missing Dagger.');
}
if (!extracted.equipment.some((entry) => entry.kind === 'armor' && entry.name === 'Leather Armor')) {
  throw new Error('Equipment is missing Leather Armor.');
}

const outDirs = [
  path.join(__dirname, '..', 'public', 'data'),
  path.join(__dirname, '..', 'web', 'public', 'data'),
];
for (const outDir of outDirs) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'srd-spells.json'), JSON.stringify(spells));
  fs.writeFileSync(path.join(outDir, 'srd-items.json'), JSON.stringify(items));
  fs.writeFileSync(path.join(outDir, 'srd-equipment.json'), JSON.stringify(extracted.equipment));
  fs.writeFileSync(path.join(outDir, 'srd-classes.json'), JSON.stringify(catalog));
  fs.writeFileSync(path.join(outDir, 'srd-monsters.json'), JSON.stringify(monsters));
  fs.writeFileSync(path.join(outDir, 'srd-backgrounds.json'), JSON.stringify(readBackgrounds(srcRoot)));
  fs.writeFileSync(path.join(outDir, 'srd-species.json'), JSON.stringify(readSpecies(srcRoot)));
  fs.writeFileSync(path.join(outDir, 'srd-glossary.json'), JSON.stringify(readGlossary(srcRoot)));
}

console.log(`Parsed ${spells.length} spells, ${items.length} magic items, ${extracted.equipment.length} equipment entries, ${extracted.classes.length} classes, ${monsters.length} monsters.`);
console.log('Sample spell:', JSON.stringify(spells.find(s => s.name === 'Fireball'), null, 2));
console.log('Sample item:', JSON.stringify(items.find(i => i.name === 'Bag of Holding'), null, 2));
console.log('Sorcerer 4:', JSON.stringify({
  cantrips: level4.cantrips,
  prepared: level4.prepared,
  slots: level4.slots,
  proficiency: level4.proficiency,
  sorceryPoints: level4.resources['Sorcery Points'],
}));
