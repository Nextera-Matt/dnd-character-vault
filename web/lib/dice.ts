export type DiceRoll = {
  formula: string;
  detail: string;
  total: number;
};

// One signed term: a modifier, or NdS with an optional keep-highest / keep-lowest.
const TERM = /^([+-])?(?:(\d*)d(\d+)(?:k([hl])(\d+))?|(\d+))/i;

function fail(message: string): never {
  throw new Error(message);
}

// Roll20-style formula: 1d20+4, 1d10+1d8, 2d20kh1, 2d20kl1.
// A leading /roll or /r is optional and ignored.
export function rollFormula(raw: string): DiceRoll {
  let text = raw.trim();
  const command = text.match(/^\/(?:roll|r)\b\s*/i);
  if (command) text = text.slice(command[0].length);
  text = text.replace(/\s+/g, "");
  if (!text) fail("Enter a formula, like 1d20+4.");
  if (text.length > 80) fail("That formula is too long.");

  const pieces: string[] = [];
  let total = 0;
  let diceUsed = 0;
  let index = 0;
  let terms = 0;
  while (index < text.length) {
    const match = text.slice(index).match(TERM);
    if (!match) fail("Could not read that formula. Try 1d20+4 or 1d10+1d8.");
    const sign = match[1] === "-" ? -1 : 1;
    if (match[6] !== undefined) {
      const modifier = Number(match[6]);
      if (!Number.isInteger(modifier) || modifier > 9999) fail("Modifiers must be whole numbers up to 9999.");
      total += sign * modifier;
      pieces.push(`${sign < 0 ? "-" : "+"}${modifier}`);
    } else {
      const count = match[2] ? Number(match[2]) : 1;
      const sides = Number(match[3]);
      const keepMode = match[4] ? match[4].toLowerCase() : "";
      const keep = match[5] ? Number(match[5]) : null;
      if (!Number.isInteger(count) || count < 1 || count > 40) fail("Roll between 1 and 40 dice in one formula.");
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) fail("Dice need between 2 and 1000 sides.");
      if (keep !== null && (keep < 1 || keep > count)) fail("Keep count has to sit between 1 and the number of dice.");
      diceUsed += count;
      if (diceUsed > 40) fail("Roll between 1 and 40 dice in one formula.");
      const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
      const kept = keep === null ? rolls : [...rolls].sort((a, b) => (keepMode === "l" ? a - b : b - a)).slice(0, keep);
      const dropped = [...rolls];
      for (const value of kept) {
        const at = dropped.indexOf(value);
        if (at >= 0) dropped.splice(at, 1);
      }
      const sum = kept.reduce((a, b) => a + b, 0);
      total += sign * sum;
      const keepLabel = keep === null ? "" : `k${keepMode}${keep}`;
      const dropLabel = dropped.length ? ` drop ${dropped.join(",")}` : "";
      pieces.push(`${sign < 0 ? "-" : "+"}${count}d${sides}${keepLabel}[${kept.join(",")}]${dropLabel}`);
    }
    index += match[0].length;
    terms += 1;
    if (terms > 12) fail("That formula has too many parts.");
  }

  if (total < -9999 || total > 9999) fail("That total is out of range.");
  const formula = text.replace(/^\+/, "");
  const detailBody = pieces.map((piece, i) => (i === 0 ? piece.replace(/^\+/, "") : piece)).join(" ");
  const detail = `${detailBody} = ${total}`;
  return {
    formula,
    detail: detail.length > 230 ? `${formula} = ${total}` : detail,
    total,
  };
}

export function isRollCommand(text: string): boolean {
  return /^\/(?:roll|r)\b/i.test(text.trim());
}
