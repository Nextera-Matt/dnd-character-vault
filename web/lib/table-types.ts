/** Smallest number of squares across the map width. Also the stand-in when the field is empty or below this. */
export const GRID_SQUARE_MIN = 10;
/** Cap on squares across the map width. The scene route stores `gridSize`; values above this are rejected. */
export const GRID_SQUARE_MAX = 100;
/**
 * Product default for a new scene and for a payload that omits the grid.
 * On the blank 2400-wide scene this is about 34px per cell, still a readable battle map at the default zoom.
 */
export const GRID_SQUARE_DEFAULT = 70;
/** World size of a scene that has no map image yet. The grid is measured across this, not the panel. */
export const EMPTY_MAP_WIDTH = 2400;
export const EMPTY_MAP_HEIGHT = 1600;

export type GridCell = {
  /** World units across one cell. Equal to `height`. */
  width: number;
  /** World units down one cell. Equal to `width`. */
  height: number;
  /** Saved square count: how many cells span the map width. */
  columns: number;
  /** How many of those square cells fit down the map. Not forced to equal `columns`. */
  rows: number;
};

export type SceneRecord = {
  id: number;
  name: string;
  active: boolean;
  gridSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  lighting: "day" | "dark";
  mapUrl: string | null;
};

export type TokenRecord = {
  id: number;
  sceneId: number;
  characterId: number | null;
  ownerUserId: number | null;
  name: string;
  color: string;
  x: number;
  y: number;
  size: number;
  layer: "player" | "gm";
  vision: "none" | "normal" | "darkvision";
  visionRadius: number;
  lightBright: number;
  lightDim: number;
  imageUrl: string | null;
  /** Conditions on a token that has no sheet behind it. */
  conditions: string;
  /** What anyone may know of an NPC token's health. Null when the token tracks no HP. */
  hpState: HpState | null;
  /** GM only: the stat block this token was placed from, and its own HP. */
  npcId: number | null;
  hpCur: number | null;
  hpMax: number | null;
};

export type HpState = "unhurt" | "hurt" | "bloodied" | "down";

export type EncounterEntry = { id: number; tokenId: number; initiative: number };

export type EncounterRecord = {
  id: number;
  round: number;
  /** Null for players while a token they cannot see has the turn. */
  activeEntryId: number | null;
  /** Highest initiative first. */
  entries: EncounterEntry[];
};

export type WallRecord = {
  id: number;
  sceneId: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  door: boolean;
  open: boolean;
};

export type DrawingRecord = {
  id: number;
  sceneId: number;
  userId: number;
  layer: "player" | "gm";
  color: string;
  width: number;
  points: Array<[number, number]>;
};

export type FogRecord = {
  id: number;
  sceneId: number;
  polygon: Array<[number, number]>;
};

export type HandoutRecord = {
  id: number;
  title: string;
  body: string;
  audience: "session" | "gm" | "selected";
  viewerIds?: number[];
};

export type TablePayload = {
  isAdmin: boolean;
  scenes: SceneRecord[];
  activeScene: SceneRecord | null;
  tokens: TokenRecord[];
  walls: WallRecord[];
  drawings: DrawingRecord[];
  fogReveals: FogRecord[];
};

export type ToolId = "select" | "pan" | "measure" | "ping" | "pen" | "erase" | "fog" | "wall" | "door";

export function mediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("/")) return value;
  const name = value.split("/").pop();
  return name ? `/api/media/${encodeURIComponent(name)}` : null;
}

/**
 * One square cell for a map of `mapWidth` by `mapHeight`.
 * `squaresAcross` is the saved count along the width. Cell height is the same length as cell width;
 * the row count is however many of those cells fit, so a wide map is not stretched into squares.
 */
export function gridCellSize(squaresAcross: number, mapWidth: number, mapHeight: number): GridCell {
  const columns = squaresAcross > 0 ? squaresAcross : GRID_SQUARE_DEFAULT;
  const width = mapWidth > 0 ? mapWidth : EMPTY_MAP_WIDTH;
  const height = mapHeight > 0 ? mapHeight : EMPTY_MAP_HEIGHT;
  const cell = width / columns;
  return { width: cell, height: cell, columns, rows: height / cell };
}

/**
 * Square count to send as `gridSize`: how many squares span the map width.
 * Empty or below the minimum becomes the smallest playable count (largest cells).
 * A valid count, including the existing default of 70, is kept.
 * Anything that is not a whole number in range is rejected.
 */
export function normalizeGridSize(value: unknown): number | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return GRID_SQUARE_MIN;
    if (!/^-?\d+$/.test(trimmed)) return null;
    return fitGridSize(Number(trimmed));
  }
  if (typeof value === "number" && Number.isInteger(value)) return fitGridSize(value);
  return null;
}

function fitGridSize(count: number): number | null {
  if (count < GRID_SQUARE_MIN) return GRID_SQUARE_MIN;
  if (count > GRID_SQUARE_MAX) return null;
  return count;
}

/** Grid actually stored on the scene. Missing data keeps the product default, not the empty-field floor. */
export function readGridSize(raw: Record<string, unknown>): number {
  const value = raw.gridSize ?? raw.grid_size;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const count = Number(value.trim());
    if (count > 0) return count;
  }
  return GRID_SQUARE_DEFAULT;
}

export function asScene(raw: Record<string, unknown>): SceneRecord {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? "Scene"),
    active: Boolean(raw.active),
    gridSize: readGridSize(raw),
    gridOffsetX: Number(raw.gridOffsetX ?? 0),
    gridOffsetY: Number(raw.gridOffsetY ?? 0),
    lighting: raw.lighting === "dark" ? "dark" : "day",
    mapUrl: mediaUrl(typeof raw.mapUrl === "string" ? raw.mapUrl : typeof raw.mapPath === "string" ? raw.mapPath : null),
  };
}

const HP_STATES: HpState[] = ["unhurt", "hurt", "bloodied", "down"];

function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function asToken(raw: Record<string, unknown>): TokenRecord {
  const vision = raw.vision === "normal" || raw.vision === "darkvision" ? raw.vision : "none";
  const hpState = HP_STATES.find((state) => state === raw.hpState) ?? null;
  return {
    id: Number(raw.id),
    sceneId: Number(raw.sceneId),
    characterId: raw.characterId == null ? null : Number(raw.characterId),
    ownerUserId: raw.ownerUserId == null ? null : Number(raw.ownerUserId),
    name: String(raw.name ?? "Token"),
    color: typeof raw.color === "string" ? raw.color : "#d4a054",
    x: Number(raw.x ?? 0),
    y: Number(raw.y ?? 0),
    size: Number(raw.size ?? 1),
    layer: raw.layer === "gm" ? "gm" : "player",
    vision,
    visionRadius: Number(raw.visionRadius ?? 0),
    lightBright: Number(raw.lightBright ?? 0),
    lightDim: Number(raw.lightDim ?? 0),
    imageUrl: mediaUrl(typeof raw.imageUrl === "string" ? raw.imageUrl : typeof raw.imagePath === "string" ? raw.imagePath : null),
    conditions: typeof raw.conditions === "string" ? raw.conditions : "",
    hpState,
    npcId: nullableNumber(raw.npcId),
    hpCur: nullableNumber(raw.hpCur),
    hpMax: nullableNumber(raw.hpMax),
  };
}
