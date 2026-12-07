// Backgrounds, species trait text, and glossary entries from the SRD 5.2.1 markdown.
// The sheet still decides which grants apply. These strings are the book wording.

const fs = require("fs");
const path = require("path");

const ABILITY_KEYS = {
  Strength: "STR",
  Dexterity: "DEX",
  Constitution: "CON",
  Intelligence: "INT",
  Wisdom: "WIS",
  Charisma: "CHA",
};

const ITEM_ALIASES = {
  "traveler's clothes": "Clothes, Traveler's",
  "book (prayers)": "Book",
  "book (history)": "Book",
  "parchment (10 sheets)": "Parchment",
  "parchment (8 sheets)": "Parchment",
  "gaming set (same as above)": "Gaming Set",
};

function splitTopLevelComma(str) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === "(") depth += 1;
    else if (str[i] === ")") depth -= 1;
    else if (str[i] === "," && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts.filter(Boolean);
}

function cells(line) {
  const parts = line.split("|").map((cell) => cell.trim());
  if (parts[0] === "") parts.shift();
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

function plainRules(markdown) {
  const lines = String(markdown || "").replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim().startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        if (!/^\|[\s|:-]+\|$/.test(lines[i].trim())) rows.push(cells(lines[i]));
        i += 1;
      }
      if (rows.length > 1) {
        const headers = rows[0];
        for (const row of rows.slice(1)) {
          const bits = headers.map((header, index) => `${header}: ${row[index] || ""}`.trim()).filter((bit) => !bit.endsWith(":"));
          if (bits.length) out.push(bits.join(". "));
        }
        out.push("");
      }
      continue;
    }
    out.push(lines[i].replace(/[*_]/g, ""));
    i += 1;
  }
  return out.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function firstPlainSentence(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  const match = flat.match(/^.*?[.!?](?:\s|$)/);
  return match ? match[0].trim() : flat;
}

function parseItem(raw) {
  const cleaned = raw.replace(/[*_]/g, "").trim();
  const aliased = ITEM_ALIASES[cleaned.toLowerCase()] || cleaned;
  const count = aliased.match(/^(\d+)\s+(.+)$/);
  if (count) {
    const plural = { Daggers: "Dagger", Pouches: "Pouch" };
    return { name: plural[count[2]] || count[2], qty: Number(count[1]) };
  }
  return { name: aliased };
}

function parsePackage(raw) {
  const items = [];
  let gold = 0;
  for (const part of splitTopLevelComma(raw)) {
    const coins = part.match(/^(\d+)\s*GP$/i);
    if (coins) {
      gold = Number(coins[1]);
      continue;
    }
    items.push(parseItem(part));
  }
  return { gold, items };
}

function field(block, label) {
  const match = block.match(new RegExp(`\\*\\*${label}:\\*\\*\\s*([^\\n]+)`));
  return match ? match[1].trim() : "";
}

function parseFeatName(raw) {
  const text = raw.replace(/\(see "Feats"\)/i, "").replace(/[*_]/g, "").trim();
  const initiate = text.match(/^Magic Initiate \(([^)]+)\)/i);
  if (initiate) return { name: "Magic Initiate", spellList: initiate[1] };
  return { name: text, spellList: "" };
}

function parseBackgrounds(markdown) {
  const descriptions = markdown.split("### Background Descriptions")[1] || "";
  const chunks = descriptions.split(/\n#### /).slice(1);
  return chunks.map((chunk) => {
    const lines = chunk.split("\n");
    const name = lines[0].trim();
    const block = lines.slice(1).join("\n");
    const abilities = field(block, "Ability Scores")
      .split(",")
      .map((part) => ABILITY_KEYS[part.trim()])
      .filter(Boolean);
    const feat = parseFeatName(field(block, "Feat"));
    const skills = field(block, "Skill Proficiencies")
      .split(/\s+and\s+|,\s*/i)
      .map((part) => part.trim())
      .filter(Boolean);
    const toolRaw = field(block, "Tool Proficiency").replace(/[*_]/g, "").replace(/\(see "Equipment"\)/i, "").trim();
    const toolChoice = /choose/i.test(toolRaw);
    const equipment = field(block, "Equipment");
    const packA = equipment.match(/\(A\)\s*([\s\S]*?);\s*or\s*\(B\)/i);
    const packB = equipment.match(/\(B\)\s*(.+)$/i);
    if (!packA || !packB) throw new Error(`${name} is missing equipment options A and B.`);
    const optionA = parsePackage(packA[1]);
    const optionB = parsePackage(packB[1]);
    if (abilities.length !== 3) throw new Error(`${name} should list three ability scores.`);
    if (skills.length !== 2) throw new Error(`${name} should list two skills.`);
    return {
      id: name.toLowerCase(),
      name,
      abilities,
      feat: feat.name,
      spellList: feat.spellList,
      skills,
      tool: toolChoice ? "" : toolRaw,
      toolChoice: toolChoice ? "Gaming Set" : "",
      optionA: { id: "A", label: packA[1].replace(/[*_]/g, "").replace(/\s+/g, " ").trim(), ...optionA },
      optionB: { id: "B", label: packB[1].replace(/[*_]/g, "").replace(/\s+/g, " ").trim(), ...optionB },
    };
  });
}

function parseSpeciesTraits(markdown) {
  const name = (markdown.split("\n")[0] || "").replace(/^#\s*/, "").trim();
  const traits = [];
  const pattern = /_\*\*(.+?)\.\*\*_([\s\S]*?)(?=\n_\*\*|\s*$)/g;
  let match = pattern.exec(markdown);
  while (match) {
    traits.push({ title: match[1].trim(), body: plainRules(match[2]) });
    match = pattern.exec(markdown);
  }
  if (!name || traits.length === 0) throw new Error(`No species traits parsed from ${name || "a species file"}.`);
  return { id: name.toLowerCase(), name, traits };
}

function parseGlossaryFile(markdown) {
  const title = (markdown.split("\n")[0] || "").replace(/^#\s*/, "").trim();
  const tagged = title.match(/^(.*?)(?:\s*\\?\[(.+?)\\?\])?$/);
  const term = (tagged && tagged[1] ? tagged[1] : title).trim();
  const kind = tagged && tagged[2] ? tagged[2].trim() : "";
  const text = plainRules(markdown.split("\n").slice(1).join("\n"));
  if (!term || !text) return null;
  const parts = text.split(/\n\n/).map((part) => part.trim()).filter(Boolean);
  const effects = parts.filter((part) => !/following effects[. ]*$/i.test(part));
  const summary = (effects.length ? effects : parts).slice(0, 2).join(" ").replace(/\s+/g, " ").trim();
  return {
    term,
    cat: /condition/i.test(kind) ? "Condition" : "Rule",
    summary: summary || firstPlainSentence(text),
    desc: text,
  };
}

function readSpecies(srcRoot) {
  const dir = path.join(srcRoot, "dnd/521/markdown/Species");
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "Character Species.md")
    .map((name) => parseSpeciesTraits(fs.readFileSync(path.join(dir, name), "utf8")))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readBackgrounds(srcRoot) {
  const file = path.join(srcRoot, "dnd/521/markdown/Backgrounds/Character Origins.md");
  const backgrounds = parseBackgrounds(fs.readFileSync(file, "utf8"));
  const names = backgrounds.map((entry) => entry.name).sort().join(", ");
  if (names !== "Acolyte, Criminal, Sage, Soldier") {
    throw new Error(`Expected the four SRD backgrounds, got ${names}.`);
  }
  return backgrounds;
}

function readGlossary(srcRoot) {
  const dir = path.join(srcRoot, "dnd/521/markdown/Glossary");
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "Rules Glossary.md")
    .map((name) => parseGlossaryFile(fs.readFileSync(path.join(dir, name), "utf8")))
    .filter(Boolean)
    .sort((a, b) => a.term.localeCompare(b.term));
}

module.exports = {
  plainRules,
  parseBackgrounds,
  parseSpeciesTraits,
  parseGlossaryFile,
  readSpecies,
  readBackgrounds,
  readGlossary,
};
