// Parses one SRD 5.2.1 monster markdown file into a stat block.
// This work includes material from the System Reference Document 5.2.1
// ("SRD 5.2.1") by Wizards of the Coast LLC, licensed under CC-BY-4.0.

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SECTIONS = {
  Traits: 'traits',
  Actions: 'actions',
  'Bonus Actions': 'bonusActions',
  Reactions: 'reactions',
  'Legendary Actions': 'legendary',
};

function plain(text) {
  return String(text || '').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
}

function firstInt(text) {
  const match = String(text || '').match(/-?\d+/);
  return match ? Number(match[0]) : null;
}

function bullet(lines, label) {
  const prefix = `- **${label}**`;
  const line = lines.find((l) => l.startsWith(prefix));
  return line ? plain(line.slice(prefix.length)) : '';
}

function abilityRows(lines) {
  const row = (label) => {
    const line = lines.find((l) => l.startsWith(`| **${label}**`));
    if (!line) return null;
    const cells = line.split('|').slice(2, 8).map((cell) => firstInt(cell));
    return cells.length === 6 && cells.every((n) => n !== null) ? cells : null;
  };
  const scores = row('Score');
  const saves = row('Saving Throw');
  const toRecord = (values) => Object.fromEntries(ABILITIES.map((key, i) => [key, values[i]]));
  return {
    abilities: scores ? toRecord(scores) : Object.fromEntries(ABILITIES.map((key) => [key, 10])),
    saves: saves ? toRecord(saves) : null,
  };
}

// "_Melee Attack Roll:_ +4, reach 5 ft. _Hit:_ 5 (1d6 + 2) Slashing damage"
function attackParts(text) {
  const toHit = text.match(/Attack Roll:_?\s*([+-]\d+)/);
  const hit = text.match(/_?Hit:_?\s*\d+\s*\(([^)]+)\)\s*([A-Za-z]+)\s+damage/);
  const entry = {};
  if (toHit) entry.toHit = Number(toHit[1]);
  if (hit) {
    entry.damage = hit[1].replace(/\s+/g, '');
    entry.damageType = hit[2];
  }
  return entry;
}

function entries(lines) {
  const out = [];
  for (const line of lines) {
    const head = line.match(/^_\*\*(.+?)\*\*_\s*(.*)$/);
    if (head) {
      const name = plain(head[1]).replace(/\.$/, '');
      out.push({ name, text: plain(head[2]), ...attackParts(head[2]) });
    } else if (out.length && line.trim()) {
      out[out.length - 1].text = `${out[out.length - 1].text} ${plain(line)}`.trim();
    } else if (!out.length && line.trim()) {
      out.push({ name: '', text: plain(line) });
    }
  }
  return out;
}

function parseMonster(markdown) {
  const lines = markdown.split('\n');
  const name = plain(lines[0].replace(/^#\s*/, ''));
  const metaLine = lines.find((l) => /^_[^*].*_$/.test(l.trim()));
  const hpText = bullet(lines, 'HP');
  const initText = bullet(lines, 'Initiative');
  const senses = bullet(lines, 'Senses');
  const { abilities, saves } = abilityRows(lines);
  const darkvision = senses.match(/Darkvision (\d+) ft/i);

  const block = {
    name,
    meta: metaLine ? plain(metaLine) : '',
    ac: firstInt(bullet(lines, 'AC')) ?? 10,
    hp: firstInt(hpText) ?? 1,
    hpDice: (hpText.match(/\(([^)]+)\)/) || [])[1] || '',
    speed: bullet(lines, 'Speed'),
    initiative: initText ? firstInt(initText) : Math.floor((abilities.dex - 10) / 2),
    abilities,
    saves,
    skills: bullet(lines, 'Skills'),
    senses,
    darkvision: darkvision ? Number(darkvision[1]) : 0,
    languages: bullet(lines, 'Languages'),
    cr: (bullet(lines, 'CR').match(/^[\d/]+/) || [''])[0],
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendary: [],
  };

  let section = null;
  let buffer = [];
  const flush = () => {
    if (section) block[section] = entries(buffer);
    buffer = [];
  };
  for (const line of lines) {
    const heading = line.match(/^## (.+)$/);
    if (heading) {
      flush();
      section = SECTIONS[heading[1].trim()] || null;
      continue;
    }
    if (section) buffer.push(line);
  }
  flush();
  return block;
}

module.exports = { parseMonster };
