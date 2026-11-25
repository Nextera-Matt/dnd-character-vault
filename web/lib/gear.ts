export type GearCategory = "weapon" | "armor" | "gear";

export type GearItem = {
  name: string;
  category: GearCategory;
  /** Set for a stack. A single non-stackable item omits this. */
  qty?: number;
  equipped?: boolean;
};

export type GearCatalogEntry = {
  name: string;
  kind: GearCategory;
  category: string;
};

export type GearCatalog = {
  byName: Map<string, GearCatalogEntry>;
  names: string[];
};

const WEAPON_NAMES = new Set(
  [
    "Club",
    "Dagger",
    "Greatclub",
    "Handaxe",
    "Javelin",
    "Light Hammer",
    "Mace",
    "Quarterstaff",
    "Sickle",
    "Spear",
    "Dart",
    "Light Crossbow",
    "Shortbow",
    "Sling",
    "Battleaxe",
    "Flail",
    "Glaive",
    "Greataxe",
    "Greatsword",
    "Halberd",
    "Lance",
    "Longsword",
    "Maul",
    "Morningstar",
    "Pike",
    "Rapier",
    "Scimitar",
    "Shortsword",
    "Trident",
    "War Pick",
    "Warhammer",
    "Whip",
    "Blowgun",
    "Hand Crossbow",
    "Heavy Crossbow",
    "Longbow",
    "Musket",
    "Pistol",
  ].map((name) => name.toLowerCase()),
);

const ARMOR_NAMES = new Set(
  [
    "Breastplate",
    "Chain Mail",
    "Chain Shirt",
    "Half Plate Armor",
    "Hide Armor",
    "Leather Armor",
    "Padded Armor",
    "Plate Armor",
    "Ring Mail",
    "Scale Mail",
    "Shield",
    "Splint Armor",
    "Studded Leather Armor",
  ].map((name) => name.toLowerCase()),
);

const STACKABLE_NAMES = new Set(
  [
    "arrow",
    "arrows",
    "bolt",
    "bolts",
    "bullet",
    "bullets",
    "bullets, firearm",
    "bullets, sling",
    "needle",
    "needles",
    "ration",
    "rations",
    "torch",
    "torches",
    "candle",
    "candles",
    "oil",
    "potion of healing",
    "spikes, iron",
  ].map((name) => name.toLowerCase()),
);

const COUNT_UNITS = new Set([
  "sheet",
  "sheets",
  "day",
  "days",
  "use",
  "uses",
  "flask",
  "flasks",
  "vial",
  "vials",
  "charge",
  "charges",
  "piece",
  "pieces",
]);

const MEASURE_WORDS = new Set([
  "ft",
  "foot",
  "feet",
  "lb",
  "lbs",
  "pound",
  "pounds",
  "gp",
  "sp",
  "cp",
  "oz",
  "ounce",
  "ounces",
  "hour",
  "hours",
  "mile",
  "miles",
]);

export const GEAR_GROUPS: { category: GearCategory; label: string }[] = [
  { category: "weapon", label: "Weapons" },
  { category: "armor", label: "Armor" },
  { category: "gear", label: "Other gear" },
];

export function cleanGearName(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function asCategory(value: unknown): GearCategory | undefined {
  return value === "weapon" || value === "armor" || value === "gear" ? value : undefined;
}

function positiveCount(value: unknown): number | undefined {
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  const whole = Math.floor(n);
  if (whole <= 1 || whole > 9999) return undefined;
  return whole;
}

export function parseGearCount(raw: string): { name: string; qty?: number } {
  const text = cleanGearName(raw);
  if (!text) return { name: "" };

  let qty: number | undefined;
  let name = text;

  const leading = text.match(/^(\d+)\s*[x×]\s*(.+)$/i) || text.match(/^(\d+)\s+(.+)$/);
  if (leading) {
    const count = Number(leading[1]);
    const rest = leading[2].trim();
    const first = rest.split(/\s+/)[0]?.toLowerCase().replace(/[.,]$/, "") ?? "";
    if (count >= 2 && count <= 9999 && rest && !MEASURE_WORDS.has(first)) {
      qty = count;
      name = rest;
    }
  }

  if (qty == null) {
    const trailing = text.match(/^(.+?)\s*[x×]\s*(\d+)$/i);
    if (trailing) {
      const count = Number(trailing[2]);
      const rest = trailing[1].trim();
      if (count >= 2 && count <= 9999 && rest) {
        qty = count;
        name = rest;
      }
    }
  }

  if (qty == null) {
    const withUnit = text.match(/^(.+?)\s*\(\s*(\d+)\s+([a-z][a-z-]*)\s*\)$/i);
    if (withUnit && COUNT_UNITS.has(withUnit[3].toLowerCase())) {
      const count = Number(withUnit[2]);
      if (count >= 2 && count <= 9999) {
        qty = count;
        name = withUnit[1].trim();
      }
    }
  }

  if (qty == null) {
    const bare = text.match(/^(.+?)\s*\(\s*(\d+)\s*\)$/);
    if (bare) {
      const count = Number(bare[2]);
      const rest = bare[1].trim();
      if (count >= 2 && count <= 9999 && rest) {
        qty = count;
        name = rest;
      }
    }
  }

  if (qty != null) {
    const days = name.match(/^days?\s+of\s+(.+)$/i) || name.match(/^days?\s+(.+)$/i);
    if (days) name = days[1].trim();
  }

  return qty != null ? { name, qty } : { name };
}

export function gearCatalogFromEquipment(entries: unknown): GearCatalog {
  const byName = new Map<string, GearCatalogEntry>();
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      const name = typeof record.name === "string" ? cleanGearName(record.name) : "";
      const kind = asCategory(record.kind);
      if (!name || !kind) continue;
      byName.set(name.toLowerCase(), {
        name,
        kind,
        category: typeof record.category === "string" ? record.category : "",
      });
    }
  }
  const names = [...byName.values()].map((entry) => entry.name).sort((a, b) => a.localeCompare(b));
  return { byName, names };
}

export function findEquipment(name: string, catalog?: GearCatalog | null): GearCatalogEntry | undefined {
  if (!catalog) return undefined;
  const key = name.trim().toLowerCase();
  const exact = catalog.byName.get(key);
  if (exact) return exact;
  if (key.endsWith("es")) {
    const plural = catalog.byName.get(key.slice(0, -2));
    if (plural) return plural;
  }
  if (key.endsWith("s")) {
    const plural = catalog.byName.get(key.slice(0, -1));
    if (plural) return plural;
  }
  return undefined;
}

export function canonicalGearName(name: string, catalog?: GearCatalog | null): string {
  const trimmed = cleanGearName(name);
  if (!catalog) return trimmed;
  const exact = catalog.byName.get(trimmed.toLowerCase());
  if (exact) return exact.name;
  const entry = findEquipment(trimmed, catalog);
  if (!entry) return trimmed;
  const lower = trimmed.toLowerCase();
  const singular = entry.name.toLowerCase();
  if (lower === `${singular}s` || lower === `${singular}es`) return entry.name;
  return trimmed;
}

export function inferGearCategory(name: string): GearCategory {
  const key = name.trim().toLowerCase();
  if (!key) return "gear";
  if (ARMOR_NAMES.has(key) || key.endsWith(" armor") || key.endsWith(" shield")) return "armor";
  if (WEAPON_NAMES.has(key)) return "weapon";
  if (key.endsWith("es") && WEAPON_NAMES.has(key.slice(0, -2))) return "weapon";
  if (key.endsWith("s") && WEAPON_NAMES.has(key.slice(0, -1))) return "weapon";
  return "gear";
}

export function classifyGearName(name: string, catalog?: GearCatalog | null): GearCategory {
  return findEquipment(name, catalog)?.kind ?? inferGearCategory(name);
}

export function isStackableGear(name: string, entry?: GearCatalogEntry): boolean {
  if (entry?.category === "Ammunition") return true;
  return STACKABLE_NAMES.has(name.trim().toLowerCase());
}

export function gearShowsQuantity(item: GearItem, catalog?: GearCatalog | null): boolean {
  if ((item.qty ?? 0) > 1) return true;
  return isStackableGear(item.name, findEquipment(item.name, catalog));
}

export function gearQuantity(item: GearItem): number {
  const qty = item.qty;
  if (typeof qty !== "number" || !Number.isFinite(qty)) return 1;
  return Math.max(1, Math.min(9999, Math.floor(qty)));
}

export function withGearQuantity(item: GearItem, qty: number, catalog?: GearCatalog | null): GearItem {
  const nextQty = Math.max(1, Math.min(9999, Math.floor(qty) || 1));
  const entry = findEquipment(item.name, catalog);
  const next: GearItem = { name: item.name, category: item.category };
  if (item.equipped && (item.category === "weapon" || item.category === "armor")) next.equipped = true;
  if (isStackableGear(item.name, entry) || nextQty > 1) next.qty = nextQty;
  return next;
}

function finishGearItem(
  name: string,
  category: GearCategory,
  qty: number | undefined,
  equipped: boolean,
  catalog?: GearCatalog | null,
): GearItem | null {
  const cleaned = canonicalGearName(name, catalog);
  if (!cleaned) return null;
  const resolved = category;
  const entry = findEquipment(cleaned, catalog);
  const stack = isStackableGear(cleaned, entry);
  const next: GearItem = { name: cleaned, category: resolved };
  if (stack) next.qty = qty && qty > 1 ? qty : 1;
  else if (qty && qty > 1) next.qty = qty;
  if (equipped && (resolved === "weapon" || resolved === "armor")) next.equipped = true;
  return next;
}

export function normalizeGearItem(item: unknown, catalog?: GearCatalog | null): GearItem | null {
  if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
    const parsed = parseGearCount(String(item));
    const name = canonicalGearName(parsed.name, catalog);
    return finishGearItem(name, classifyGearName(name, catalog), parsed.qty, false, catalog);
  }
  if (item && typeof item === "object" && !Array.isArray(item)) {
    const record = item as Record<string, unknown>;
    const rawName = typeof record.name === "string" ? record.name : "";
    const parsed = parseGearCount(rawName);
    const name = canonicalGearName(parsed.name, catalog);
    const stored = asCategory(record.category);
    const category = stored ?? classifyGearName(name, catalog);
    const qty = positiveCount(record.qty) ?? parsed.qty;
    return finishGearItem(name, category, qty, record.equipped === true, catalog);
  }
  return null;
}

export function normalizeGearList(value: unknown, catalog?: GearCatalog | null): GearItem[] {
  if (!Array.isArray(value)) return [];
  const items: GearItem[] = [];
  for (const entry of value) {
    const item = normalizeGearItem(entry, catalog);
    if (item) items.push(item);
  }
  return items;
}

export function gearItemFromName(raw: string, catalog?: GearCatalog | null): GearItem | null {
  const parsed = parseGearCount(raw);
  const name = canonicalGearName(parsed.name, catalog);
  if (!name) return null;
  return finishGearItem(name, classifyGearName(name, catalog), parsed.qty, false, catalog);
}

/** Refine names and groups from the SRD list. A category the owner moved stays put. */
export function applyCatalogToGear(value: unknown, catalog: GearCatalog | null): GearItem[] {
  const items = normalizeGearList(value);
  if (!catalog) return items;
  return items.map((item) => {
    const inferred = inferGearCategory(item.name);
    const name = canonicalGearName(item.name, catalog);
    const automatic = item.category === inferred || item.category === inferGearCategory(name);
    const category = automatic ? classifyGearName(name, catalog) : item.category;
    const entry = findEquipment(name, catalog);
    const stack = isStackableGear(name, entry);
    const next: GearItem = { name, category };
    if (stack) next.qty = item.qty && item.qty > 1 ? item.qty : 1;
    else if (item.qty && item.qty > 1) next.qty = item.qty;
    if (item.equipped && (category === "weapon" || category === "armor")) next.equipped = true;
    return next;
  });
}

export type GearGroup = {
  category: GearCategory;
  label: string;
  rows: { item: GearItem; index: number }[];
};

export function groupGear(items: GearItem[], query = ""): GearGroup[] {
  const q = query.trim().toLowerCase();
  const buckets: Record<GearCategory, GearGroup["rows"]> = { weapon: [], armor: [], gear: [] };
  items.forEach((item, index) => {
    if (q && !item.name.toLowerCase().includes(q)) return;
    const category = item.category === "weapon" || item.category === "armor" ? item.category : "gear";
    buckets[category].push({ item, index });
  });
  for (const category of Object.keys(buckets) as GearCategory[]) {
    buckets[category].sort((a, b) => {
      const equipped = Number(b.item.equipped === true) - Number(a.item.equipped === true);
      if (equipped !== 0) return equipped;
      return a.item.name.localeCompare(b.item.name);
    });
  }
  return GEAR_GROUPS.map((group) => ({ ...group, rows: buckets[group.category] }));
}
