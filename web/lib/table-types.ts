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

export function asScene(raw: Record<string, unknown>): SceneRecord {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? "Scene"),
    active: Boolean(raw.active),
    gridSize: Number(raw.gridSize ?? 70),
    gridOffsetX: Number(raw.gridOffsetX ?? 0),
    gridOffsetY: Number(raw.gridOffsetY ?? 0),
    lighting: raw.lighting === "dark" ? "dark" : "day",
    mapUrl: mediaUrl(typeof raw.mapUrl === "string" ? raw.mapUrl : typeof raw.mapPath === "string" ? raw.mapPath : null),
  };
}

export function asToken(raw: Record<string, unknown>): TokenRecord {
  const vision = raw.vision === "normal" || raw.vision === "darkvision" ? raw.vision : "none";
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
  };
}
