// Equipment, class tables, and choice lists from the SRD 5.2.1 markdown.
// Descriptions stay SRD text. Next-step strings are short coaching lines.

const fs = require("fs");
const path = require("path");

const CLASS_ORDER = [
  "Barbarian",
  "Bard",
  "Cleric",
  "Druid",
  "Fighter",
  "Monk",
  "Paladin",
  "Ranger",
  "Rogue",
  "Sorcerer",
  "Warlock",
  "Wizard",
];

const SPELL_ABILITY = {
  bard: "CHA",
  sorcerer: "CHA",
  warlock: "CHA",
  paladin: "CHA",
  cleric: "WIS",
  druid: "WIS",
  ranger: "WIS",
  wizard: "INT",
};

const ABILITY_WORDS = [
  ["strength", "STR"],
  ["dexterity", "DEX"],
  ["constitution", "CON"],
  ["intelligence", "INT"],
  ["wisdom", "WIS"],
  ["charisma", "CHA"],
];

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function splitRow(line) {
  const parts = line.split("|").map((cell) => cell.trim().replace(/\s+/g, " "));
  if (parts[0] === "") parts.shift();
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

function isBlank(value) {
  const text = (value || "").trim();
  return text === "" || text === "—" || text === "–" || text === "-";
}

function clean(value) {
  return isBlank(value) ? "" : value.trim();
}

function parseTables(md) {
  const lines = md.split("\n");
  const tables = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].startsWith("|") && i + 1 < lines.length && /^\|[\s|:-]+\|/.test(lines[i + 1])) {
      const headers = splitRow(lines[i]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].startsWith("|")) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      tables.push({ headers, rows });
      continue;
    }
    i += 1;
  }
  return tables;
}

function ordinal(header) {
  const match = header.match(/(\d+)\s*(st|nd|rd|th)/i);
  return match ? Number(match[1]) : null;
}

function firstSentence(text) {
  const flat = text
    .replace(/[_*]/g, "")
    .replace(/\s+/g, " ")
    .replace(/Cost:\s*\d+\s*Sorcery Points?\s*/i, "")
    .trim();
  if (!flat) return "";
  const match = flat.match(/^(.{1,240}?[.])(?:\s|$)/);
  return (match ? match[1] : flat.slice(0, 220)).trim();
}

function coach(className, feature) {
  const name = feature.toLowerCase();
  if (/subclass feature/.test(name)) {
    return `Record the ${className} subclass feature you gain at this level. If your subclass is not the one printed in the SRD, write the feature in your own words.`;
  }
  if (/subclass/.test(name)) {
    return `Choose a ${className} subclass. The list is only the subclass printed in the SRD. Type a name if yours is different, and do not paste text from another book.`;
  }
  if (/ability score/.test(name)) {
    return "Take the Ability Score Improvement feat, or raise one score by 2 or two scores by 1. Nothing changes until you accept. You can skip the scores and record a feat name instead.";
  }
  if (/epic boon/.test(name)) {
    return "Choose an Epic Boon feat, or another feat you qualify for. Leave ability scores unchanged if you take the feat.";
  }
  if (/metamagic/.test(name)) {
    return "Choose Metamagic options and save them. Twinned Spell costs 1 sorcery point to raise a spell's effective level by 1 when a higher slot could already target an extra creature.";
  }
  if (/weapon mastery/.test(name)) {
    return "Choose weapons up to the Weapon Mastery number. You can change one of them after a Long Rest.";
  }
  if (/fighting style/.test(name)) {
    return "Pick a Fighting Style from the SRD list. Fighter, Paladin, and Ranger each gain the choice at the level the table shows.";
  }
  if (/expertise/.test(name)) {
    return "Choose skills you are already proficient in. Expertise adds your Proficiency Bonus a second time.";
  }
  if (/eldritch invocation/.test(name)) {
    return "Choose invocations up to the number in the Invocations column. Options above your level stay out of the list.";
  }
  if (/spellcasting|pact magic/.test(name)) {
    return `Choose ${className} cantrips and prepared spells up to the table, only of a level you can cast.`;
  }
  if (/divine order|primal order|elemental fury|blessed strikes|hunter's prey|defensive tactics|elemental affinity/.test(name)) {
    return `Choose one ${feature} option and save it on the sheet.`;
  }
  if (/sneak attack/.test(name)) return "Note the Sneak Attack dice from the table. Add them once on a turn when the attack qualifies.";
  if (/^rage$/.test(name)) return "Track how many Rages you have and the rage damage bonus. You enter Rage as a Bonus Action.";
  if (/font of magic/.test(name)) return "Set sorcery points to the table. You cannot keep more than that number.";
  if (/extra attack|two extra|three extra/.test(name)) return "Update how many attacks you make with the Attack action.";
  if (/wild shape/.test(name)) return "Record your known Beast forms. The suggested SRD forms are a starting list; type another legal form if you use one.";
  if (/magical secrets|magical discoveries/.test(name)) return "You may prepare spells from the other SRD lists named in the feature. They count as spells of this class.";
  return `Write "${feature}" into your traits and use it when you play.`;
}

function splitFeatures(cell) {
  if (isBlank(cell)) return [];
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of cell) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter((part) => part && !isBlank(part));
}

function sectionAfter(md, heading) {
  const start = md.indexOf(heading);
  if (start < 0) return "";
  const rest = md.slice(start + heading.length);
  const next = rest.search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next);
}

function namedBlocks(section) {
  const blocks = [];
  const re = /^### (.+)$/gm;
  const indexes = [];
  let match;
  while ((match = re.exec(section))) indexes.push({ name: match[1].trim(), index: match.index, end: match.index + match[0].length });
  indexes.forEach((block, i) => {
    const stop = i + 1 < indexes.length ? indexes[i + 1].index : section.length;
    blocks.push({ name: block.name, body: section.slice(block.end, stop).trim() });
  });
  return blocks;
}

function labeledOptions(body) {
  const options = [];
  const re = /_\*\*([^*]+?)\.\*\*_([\s\S]*?)(?=_\*\*|$)/g;
  let match;
  while ((match = re.exec(body))) {
    const name = match[1].replace(/\s+/g, " ").trim();
    if (/cost|prerequisite|repeatable/i.test(name)) continue;
    options.push({ name, detail: firstSentence(match[2]), minLevel: 1 });
  }
  return options;
}

function optionList(section) {
  return namedBlocks(section).map((block) => {
    const levelMatch = block.body.match(/Level\s+(\d+)\+/i);
    return {
      name: block.name.replace(/\s+/g, " ").trim(),
      detail: firstSentence(block.body.replace(/_Prerequisite:[^_]*_/gi, "")),
      minLevel: levelMatch ? Number(levelMatch[1]) : 1,
    };
  });
}

function parseSubclasses(md) {
  const subclasses = [];
  const re = /^## [^\n]*Subclass: (.+)$/gm;
  const found = [];
  let match;
  while ((match = re.exec(md))) found.push({ name: match[1].trim(), index: match.index + match[0].length });
  found.forEach((block, i) => {
    const stop = i + 1 < found.length ? md.indexOf("\n## ", block.index) : md.length;
    const body = md.slice(block.index, stop < 0 ? md.length : stop);
    const features = [];
    const featureRe = /^### Level (\d+): (.+)$/gm;
    let feature;
    while ((feature = featureRe.exec(body))) {
      features.push({
        level: Number(feature[1]),
        name: feature[2].trim(),
        nextStep: coach(block.name, feature[2].trim()),
      });
    }
    subclasses.push({ name: block.name, features });
  });
  return subclasses;
}

function parseSpellList(file) {
  if (!fs.existsSync(file)) return [];
  const lines = read(file).split("\n");
  let level = null;
  const spells = [];
  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (/cantrip|level 0/i.test(line)) level = 0;
      else {
        const match = line.match(/Level (\d+)/i);
        level = match ? Number(match[1]) : null;
      }
      continue;
    }
    if (level == null || !line.startsWith("|") || /^\|\s*-+/.test(line)) continue;
    const name = splitRow(line)[0].replace(/_/g, "").trim();
    if (!name || /^spell$/i.test(name)) continue;
    spells.push({ name, level });
  }
  return spells;
}

function parseClass(md, className) {
  const id = className.toLowerCase();
  const tables = parseTables(md);
  const core = tables.find((table) => table.headers.length === 2 && table.rows.some((row) => /hit point die/i.test(row[0] || "")));
  let hitDie = 8;
  let primaryAbilityText = "";
  let primaryAbilities = [];
  if (core) {
    for (const row of [core.headers, ...core.rows]) {
      const label = row[0] || "";
      const value = row[1] || "";
      if (/hit point die/i.test(label)) {
        const die = value.match(/D(\d+)/i);
        if (die) hitDie = Number(die[1]);
      }
      if (/primary ability/i.test(label)) {
        primaryAbilityText = value;
        primaryAbilities = ABILITY_WORDS.filter(([word]) => new RegExp(word, "i").test(value)).map(([, key]) => key);
      }
    }
  }
  const featureTable = tables.find((table) => table.headers.some((header) => /class features/i.test(header)));
  if (!featureTable) throw new Error(`No class feature table for ${className}`);
  const headers = featureTable.headers;
  const slotStart = headers.findIndex((header) => /spell slots/i.test(header));
  const pact = slotStart >= 0 && /slot level/i.test(headers[slotStart + 1] || "");
  const slotColumns = [];
  if (slotStart >= 0 && !pact) {
    headers.forEach((header, index) => {
      if (index < slotStart) return;
      const level = ordinal(header);
      if (level) slotColumns.push({ index, level });
    });
  }
  const levels = featureTable.rows.map((row) => {
    const level = Number(row[0]);
    const proficiency = Number(String(row[1] || "").replace("+", "")) || 0;
    const features = splitFeatures(row[2] || "").map((name) => ({ name, nextStep: coach(className, name) }));
    const resources = {};
    headers.forEach((header, index) => {
      if (index < 3) return;
      if (/cantrips|prepared spells|spell slots|slot level/i.test(header)) return;
      if (slotColumns.some((column) => column.index === index)) return;
      resources[header] = clean(row[index] || "");
    });
    const cantripIndex = headers.findIndex((header) => /^cantrips$/i.test(header));
    const preparedIndex = headers.findIndex((header) => /prepared spells/i.test(header));
    const cantrips = cantripIndex >= 0 && !isBlank(row[cantripIndex]) ? Number(row[cantripIndex]) : null;
    const prepared = preparedIndex >= 0 && !isBlank(row[preparedIndex]) ? Number(row[preparedIndex]) : null;
    let slots = [];
    let pactSlots = null;
    if (pact) {
      const count = Number(row[slotStart]) || 0;
      const slotLevel = Number(row[slotStart + 1]) || 0;
      pactSlots = { count, slotLevel };
      if (count > 0 && slotLevel > 0) slots = [{ level: slotLevel, total: count }];
    } else {
      slots = slotColumns.map((column) => ({ level: column.level, total: isBlank(row[column.index]) ? 0 : Number(row[column.index]) || 0 }));
    }
    return { level, proficiency, features, resources, cantrips, prepared, slots, pact: pactSlots };
  });
  return {
    id,
    name: className,
    hitDie,
    primaryAbilities,
    primaryAbilityText,
    spellcastingAbility: SPELL_ABILITY[id] || null,
    levels,
    spells: [],
    subclasses: parseSubclasses(md),
    choices: [],
  };
}

function inlineChoice(partial) {
  return {
    single: false,
    custom: false,
    replaceOnLevel: false,
    resource: "",
    optionSource: "inline",
    weaponFilter: "any",
    grants: [],
    options: [],
    classSkills: [],
    spellLists: [],
    spellLevel: null,
    spellLevelByGrant: {},
    note: "",
    storage: "picks",
    ...partial,
  };
}

function buildChoices(classDef, md, catalogs) {
  const id = classDef.id;
  const choices = [];
  const subclassLevel = (classDef.levels.find((row) => row.features.some((feature) => /subclass/i.test(feature.name) && !/subclass feature/i.test(feature.name))) || {}).level || 3;
  choices.push(inlineChoice({
    id: "subclass",
    label: "Subclass",
    storage: "subclass",
    single: true,
    custom: true,
    grants: [{ level: subclassLevel, count: 1 }],
    options: classDef.subclasses.map((subclass) => ({
      name: subclass.name,
      detail: "Printed in the SRD. Other subclasses are not included; type a name if you use one.",
      minLevel: 1,
    })),
    note: "Only the subclass written in the SRD is listed. Type another name if you need it. Do not paste non-SRD subclass text.",
  }));

  if (id === "sorcerer") {
    choices.push(inlineChoice({
      id: "metamagic",
      label: "Metamagic",
      storage: "metamagic",
      custom: true,
      replaceOnLevel: true,
      grants: [{ level: 2, count: 2 }, { level: 10, count: 4 }, { level: 17, count: 6 }],
      options: optionList(sectionAfter(md, "## Metamagic Options")),
      note: "You can replace one known option whenever you gain a level. Twinned Spell spends 1 sorcery point to raise the effective level by 1.",
    }));
    const affinity = featureBody(md, "Elemental Affinity");
    const types = affinity.match(/Acid, Cold, Fire, Lightning, or Poison/i);
    choices.push(inlineChoice({
      id: "elementalAffinity",
      label: "Elemental Affinity",
      single: true,
      grants: [{ level: 6, count: 1, requiresSubclass: "Draconic Sorcery" }],
      options: (types ? ["Acid", "Cold", "Fire", "Lightning", "Poison"] : []).map((name) => ({ name, detail: "Damage type for your draconic affinity.", minLevel: 1 })),
      note: "Only if you took Draconic Sorcery.",
    }));
  }

  if (id === "warlock") {
    choices.push(inlineChoice({
      id: "invocations",
      label: "Eldritch Invocations",
      storage: "invocations",
      custom: true,
      replaceOnLevel: true,
      resource: "Eldritch Invocations",
      options: optionList(sectionAfter(md, "## Eldritch Invocation Options")),
      note: "The number is the Invocations column. A prerequisite level hides an option until you reach it. You can replace one when you gain a level.",
    }));
    choices.push(inlineChoice({
      id: "mysticArcanum",
      label: "Mystic Arcanum",
      custom: true,
      optionSource: "spells",
      spellLists: ["warlock"],
      grants: [{ level: 11, count: 1 }, { level: 13, count: 2 }, { level: 15, count: 3 }, { level: 17, count: 4 }],
      spellLevelByGrant: { 11: 6, 13: 7, 15: 8, 17: 9 },
      note: "Each new arcanum is one spell of the level the table names. It does not use a pact slot.",
    }));
    choices.push(inlineChoice({
      id: "fiendishResilience",
      label: "Fiendish Resilience",
      single: true,
      grants: [{ level: 10, count: 1, requiresSubclass: "Fiend Patron" }],
      options: ["Acid", "Cold", "Fire", "Lightning", "Necrotic", "Poison", "Psychic", "Radiant", "Thunder"].map((name) => ({
        name,
        detail: "Resistance until you pick a different type after a rest. Force is excluded.",
        minLevel: 1,
      })),
    }));
  }

  if (id === "fighter" || id === "paladin" || id === "ranger") {
    const extras = labeledOptions(featureBody(md, "Fighting Style")).filter((option) => /warrior/i.test(option.name));
    const grants = id === "fighter"
      ? [{ level: 1, count: 1 }, { level: 7, count: 2, requiresSubclass: "Champion" }]
      : [{ level: 2, count: 1 }];
    choices.push(inlineChoice({
      id: "fightingStyle",
      label: "Fighting Style",
      storage: "fightingStyle",
      custom: true,
      replaceOnLevel: id === "fighter",
      grants,
      options: catalogs.fightingStyles.map((style) => ({ name: style.name, detail: style.detail, minLevel: 1 })).concat(extras),
      note: id === "fighter"
        ? "Champion adds a second style at level 7. You can replace a style when you gain a fighter level."
        : "You can take a Fighting Style feat or the option printed under this class.",
    }));
  }

  if (id === "barbarian" || id === "fighter" || id === "paladin" || id === "ranger" || id === "rogue") {
    choices.push(inlineChoice({
      id: "weaponMastery",
      label: "Weapon Mastery",
      storage: "weaponMastery",
      custom: true,
      resource: "Weapon Mastery",
      optionSource: "weapons",
      weaponFilter: id === "barbarian" ? "melee" : "any",
      note: id === "barbarian"
        ? "Simple or martial melee weapons. You can change one after a Long Rest."
        : "Weapons you are proficient with. You can change one after a Long Rest.",
    }));
  }

  if (id === "bard" || id === "rogue" || id === "ranger" || id === "wizard") {
    const grants = {
      bard: [{ level: 2, count: 2 }, { level: 9, count: 4 }],
      rogue: [{ level: 1, count: 2 }, { level: 6, count: 4 }],
      ranger: [{ level: 2, count: 1 }, { level: 9, count: 3 }],
      wizard: [{ level: 2, count: 1 }],
    }[id];
    const classSkills = id === "wizard" ? ["Arcana", "History", "Investigation", "Medicine", "Nature", "Religion"] : [];
    choices.push(inlineChoice({
      id: "expertise",
      label: id === "wizard" ? "Scholar" : "Expertise",
      storage: "expertise",
      grants,
      classSkills,
      optionSource: "skills",
      note: classSkills.length
        ? "Choose one of these skills that you are already proficient in."
        : "Choose skills you are already proficient in.",
    }));
  }

  if (id === "cleric") {
    choices.push(inlineChoice({
      id: "divineOrder",
      label: "Divine Order",
      single: true,
      grants: [{ level: 1, count: 1 }],
      options: labeledOptions(featureBody(md, "Divine Order")),
    }));
    choices.push(inlineChoice({
      id: "blessedStrikes",
      label: "Blessed Strikes",
      single: true,
      grants: [{ level: 7, count: 1 }],
      options: labeledOptions(featureBody(md, "Blessed Strikes")),
    }));
  }

  if (id === "druid") {
    choices.push(inlineChoice({
      id: "primalOrder",
      label: "Primal Order",
      single: true,
      grants: [{ level: 1, count: 1 }],
      options: labeledOptions(featureBody(md, "Primal Order")),
    }));
    choices.push(inlineChoice({
      id: "wildShape",
      label: "Wild Shape forms",
      custom: true,
      grants: [{ level: 2, count: 4 }, { level: 4, count: 6 }, { level: 8, count: 8 }],
      options: ["Rat", "Riding Horse", "Spider", "Wolf"].map((name) => ({
        name,
        detail: "Recommended Beast form. Other legal beasts can be typed. Monster stat blocks are not in this checkout.",
        minLevel: 1,
      })),
      note: "You can replace one form after a Long Rest. Fly speeds are allowed from level 8.",
    }));
    choices.push(inlineChoice({
      id: "land",
      label: "Circle of the Land",
      single: true,
      grants: [{ level: 3, count: 1, requiresSubclass: "Circle of the Land" }],
      options: ["Arid", "Polar", "Temperate", "Tropical"].map((name) => ({
        name,
        detail: "Land spells of your druid level and lower are prepared. You can change this after a Long Rest.",
        minLevel: 1,
      })),
    }));
    choices.push(inlineChoice({
      id: "elementalFury",
      label: "Elemental Fury",
      single: true,
      grants: [{ level: 7, count: 1 }],
      options: labeledOptions(featureBody(md, "Elemental Fury")),
    }));
  }

  if (id === "barbarian") {
    choices.push(inlineChoice({
      id: "primalKnowledge",
      label: "Primal Knowledge",
      single: true,
      optionSource: "skills",
      classSkills: ["Animal Handling", "Athletics", "Intimidation", "Nature", "Perception", "Survival"],
      grants: [{ level: 3, count: 1 }],
      note: "One more skill from the barbarian list. This marks it proficient.",
    }));
  }

  if (id === "bard") {
    choices.push(inlineChoice({
      id: "bonusSkills",
      label: "College of Lore skills",
      optionSource: "skills",
      grants: [{ level: 3, count: 3, requiresSubclass: "College of Lore" }],
      note: "Three skills of your choice. They are marked proficient.",
    }));
    choices.push(inlineChoice({
      id: "magicalDiscoveries",
      label: "Magical Discoveries",
      custom: true,
      optionSource: "spells",
      spellLists: ["cleric", "druid", "wizard"],
      grants: [{ level: 6, count: 2, requiresSubclass: "College of Lore" }],
      note: "Two spells from the Cleric, Druid, or Wizard lists. A cantrip or a level you can cast.",
    }));
  }

  if (id === "ranger") {
    choices.push(inlineChoice({
      id: "languages",
      label: "Deft Explorer languages",
      custom: true,
      optionSource: "languages",
      grants: [{ level: 2, count: 2 }],
      note: "Two languages. The SRD language list is the picker; type another if you use it.",
    }));
    choices.push(inlineChoice({
      id: "huntersPrey",
      label: "Hunter's Prey",
      single: true,
      grants: [{ level: 3, count: 1, requiresSubclass: "Hunter" }],
      options: labeledOptions(featureBody(md, "Hunter's Prey")),
      note: "You can swap this option after a Short or Long Rest.",
    }));
    choices.push(inlineChoice({
      id: "defensiveTactics",
      label: "Defensive Tactics",
      single: true,
      grants: [{ level: 7, count: 1, requiresSubclass: "Hunter" }],
      options: labeledOptions(featureBody(md, "Defensive Tactics")),
      note: "You can swap this option after a Short or Long Rest.",
    }));
  }

  if (id === "rogue") {
    choices.push(inlineChoice({
      id: "languages",
      label: "Thieves' Cant language",
      custom: true,
      optionSource: "languages",
      grants: [{ level: 1, count: 1 }],
      note: "Thieves' Cant is fixed. Choose the one other language.",
    }));
  }

  if (id === "wizard") {
    const grants = [];
    for (let level = 1; level <= 20; level += 1) grants.push({ level, count: 6 + (level - 1) * 2 });
    choices.push(inlineChoice({
      id: "spellbook",
      label: "Spellbook",
      custom: true,
      optionSource: "spells",
      spellLists: ["wizard"],
      grants,
      note: "Six level 1 spells at level 1, then two more wizard spells each level after that. Prepared spells are chosen from this book.",
    }));
    choices.push(inlineChoice({
      id: "spellMastery1",
      label: "Spell Mastery (level 1)",
      single: true,
      custom: true,
      optionSource: "spells",
      spellLists: ["wizard"],
      spellLevel: 1,
      grants: [{ level: 18, count: 1 }],
      note: "A level 1 wizard spell with a casting time of an action.",
    }));
    choices.push(inlineChoice({
      id: "spellMastery2",
      label: "Spell Mastery (level 2)",
      single: true,
      custom: true,
      optionSource: "spells",
      spellLists: ["wizard"],
      spellLevel: 2,
      grants: [{ level: 18, count: 1 }],
    }));
    choices.push(inlineChoice({
      id: "signatureSpells",
      label: "Signature Spells",
      custom: true,
      optionSource: "spells",
      spellLists: ["wizard"],
      spellLevel: 3,
      grants: [{ level: 20, count: 2 }],
    }));
  }

  return choices;
}

function featureBody(md, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = md.match(new RegExp(`### Level \\d+: ${escaped}\\n([\\s\\S]*?)(?=\\n### |\\n## |$)`));
  return match ? match[1] : "";
}

function parseFeats(featsDir) {
  if (!fs.existsSync(featsDir)) return [];
  const { plainRules } = require("./srd-rules");
  return fs.readdirSync(featsDir)
    .filter((name) => name.endsWith(".md") && name !== "Feats.md")
    .map((name) => {
      const raw = read(path.join(featsDir, name));
      const lines = raw.split("\n");
      const title = lines[0].replace(/^#\s*/, "").trim();
      const subtitle = (lines.find((line) => line.startsWith("_")) || "").replace(/^_|_$/g, "");
      let category = "General";
      if (/fighting style/i.test(subtitle)) category = "Fighting Style";
      else if (/epic boon/i.test(subtitle)) category = "Epic Boon";
      else if (/origin/i.test(subtitle)) category = "Origin";
      const bodyStart = lines.findIndex((line) => line.startsWith("_"));
      const detail = plainRules(lines.slice(bodyStart + 1).join("\n"));
      return { name: title, category, detail };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function parseEquipment(equipDir) {
  const entries = [];
  const weaponsMd = read(path.join(equipDir, "Weapons.md"));
  for (const table of parseTables(weaponsMd)) {
    const title = table.headers[0] || "";
    const category = /martial/i.test(title) ? "Martial" : /simple/i.test(title) ? "Simple" : "";
    const range = /ranged/i.test(title) ? "Ranged" : /melee/i.test(title) ? "Melee" : "";
    if (!category || !range) continue;
    if (!/damage/i.test(table.headers[1] || "")) continue;
    for (const row of table.rows) {
      if (!row[0]) continue;
      entries.push({
        kind: "weapon",
        name: row[0],
        category,
        range,
        damage: clean(row[1]),
        properties: clean(row[2]),
        mastery: clean(row[3]),
        weight: clean(row[4]),
        cost: clean(row[5]),
        description: "",
      });
    }
  }
  const armorMd = read(path.join(equipDir, "Armor.md"));
  for (const table of parseTables(armorMd)) {
    const title = table.headers[0] || "";
    const category = /light/i.test(title) ? "Light" : /medium/i.test(title) ? "Medium" : /heavy/i.test(title) ? "Heavy" : /shield/i.test(title) ? "Shield" : "";
    if (!category) continue;
    for (const row of table.rows) {
      if (!row[0]) continue;
      const shield = category === "Shield";
      entries.push({
        kind: "armor",
        name: row[0],
        category,
        ac: clean(row[1]),
        strength: shield ? "" : clean(row[2]),
        stealth: shield ? "" : clean(row[3]),
        weight: clean(shield ? row[2] : row[4]),
        cost: clean(shield ? row[3] : row[5]),
        description: "",
      });
    }
  }
  const ammo = read(path.join(equipDir, "Ammunition.md"));
  const ammoIntro = firstSentence(ammo.split("\n").slice(1).join("\n"));
  const ammoTable = parseTables(ammo).find((table) => /type/i.test(table.headers[0] || ""));
  if (ammoTable) {
    for (const row of ammoTable.rows) {
      entries.push({
        kind: "gear",
        name: row[0],
        category: "Ammunition",
        cost: clean(row[4]),
        weight: clean(row[3]),
        description: `${ammoIntro} Amount ${clean(row[1])}. Storage: ${clean(row[2])}.`,
      });
    }
  }
  const mounts = read(path.join(equipDir, "Mounts and Vehicles.md"));
  for (const table of parseTables(mounts)) {
    const header = (table.headers[0] || "").toLowerCase();
    if (header !== "item") continue;
    const carrying = /carrying/i.test(table.headers[1] || "");
    for (const row of table.rows) {
      entries.push({
        kind: "gear",
        name: row[0],
        category: "Mounts",
        cost: clean(carrying ? row[2] : row[2]),
        weight: carrying ? "" : clean(row[1]),
        description: carrying ? `Carrying capacity ${clean(row[1])}.` : "",
      });
    }
  }
  const skip = new Set([
    "Weapons.md",
    "Armor.md",
    "Adventuring Gear.md",
    "Tools.md",
    "Ammunition.md",
    "Mounts and Vehicles.md",
    "Equipment.md",
    "Magic Items.md",
    "Crafting Nonmagical Items.md",
    "Scribing Spell Scrolls.md",
    "Brewing Potions of Healing.md",
  ]);
  for (const file of fs.readdirSync(equipDir)) {
    if (!file.endsWith(".md") || skip.has(file)) continue;
    const raw = read(path.join(equipDir, file));
    const lines = raw.split("\n");
    const name = lines[0].replace(/^#\s*/, "").trim();
    const cost = (raw.match(/\*\*Cost:\*\*\s*([^\n]+)/i) || [])[1] || "";
    const weight = (raw.match(/\*\*Weight:\*\*\s*([^\n]+)/i) || [])[1] || "";
    const description = lines.slice(1).join("\n").trim();
    let category = "Adventuring Gear";
    if (/pack$/i.test(name)) category = "Packs";
    else if (/tools|supplies|kit|instrument|gaming set/i.test(name) || (/\*\*Ability:\*\*/.test(raw) && /\*\*Utilize:\*\*/.test(raw))) category = "Tools";
    entries.push({
      kind: "gear",
      name,
      category,
      cost: cost.replace(/\*\*/g, "").trim(),
      weight: weight.replace(/\*\*/g, "").trim(),
      description,
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

function parseClasses(srcRoot) {
  const classRoot = path.join(srcRoot, "dnd/521/markdown/Classes");
  const feats = parseFeats(path.join(srcRoot, "dnd/521/markdown/Feats"));
  const fightingStyles = feats.filter((feat) => feat.category === "Fighting Style");
  const classes = CLASS_ORDER.map((className) => {
    const md = read(path.join(classRoot, className, `${className}.md`));
    const classDef = parseClass(md, className);
    classDef.spells = parseSpellList(path.join(classRoot, className, `${className} Spell List.md`));
    classDef.choices = buildChoices(classDef, md, { fightingStyles });
    return classDef;
  });
  const equipment = parseEquipment(path.join(srcRoot, "dnd/521/markdown/Equipment"));
  const weapons = equipment.filter((entry) => entry.kind === "weapon").map((entry) => ({ name: entry.name, melee: entry.range === "Melee" }));
  return { classes, feats, fightingStyles, weapons, equipment };
}

module.exports = { parseClasses };
