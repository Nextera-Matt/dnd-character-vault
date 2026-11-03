import type { ThemeId } from "@/lib/themes";

export type WeaveMood = {
  camZ: number;
  camY: number;
  rotY: number;
  edge: number;
  flow: number;
  dim: number;
};

export type WeavePalette = {
  die: string;
  dieHot: string;
  ring: string;
  /** How loudly the dice sit behind the page. Light rooms stay quieter. */
  presence: number;
};

/** Route moods: the camera's scroll journey, one stance per rite. */
export const WEAVE_MOODS: Record<string, WeaveMood> = {
  gate: { camZ: 12.2, camY: 1.15, rotY: 0, edge: 0.28, flow: 0.62, dim: 0.7 },
  vault: { camZ: 13.2, camY: 1.45, rotY: 0.18, edge: 0.16, flow: 0.38, dim: 0.36 },
  table: { camZ: 10.6, camY: 0.45, rotY: -0.12, edge: 0.34, flow: 0.85, dim: 0.48 },
  rite: { camZ: 13.6, camY: 1.55, rotY: 0.08, edge: 0.14, flow: 0.32, dim: 0.28 },
  lore: { camZ: 12.6, camY: 1.25, rotY: 0, edge: 0.2, flow: 0.42, dim: 0.4 },
};

export function moodForPath(pathname: string): { key: string; mood: WeaveMood } {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "" || p === "/") return { key: "gate", mood: WEAVE_MOODS.gate };
  if (p.startsWith("/session")) return { key: "table", mood: WEAVE_MOODS.table };
  if (p.startsWith("/sheet")) return { key: "rite", mood: WEAVE_MOODS.rite };
  if (p.startsWith("/vault")) return { key: "vault", mood: WEAVE_MOODS.vault };
  return { key: "lore", mood: WEAVE_MOODS.lore };
}

/** Theme palettes: the same dice, inked like each theme's room. */
export const WEAVE_PALETTES: Record<string, WeavePalette> = {
  "": {
    die: "#e4b15c",
    dieHot: "#f4ead8",
    ring: "#6e2c28",
    presence: 0.72,
  },
  scriptorium: {
    die: "#24180f",
    dieHot: "#9c2a24",
    ring: "#8a6844",
    presence: 0.55,
  },
  moonwell: {
    die: "#d7dee8",
    dieHot: "#f4f7fb",
    ring: "#8e9bab",
    presence: 0.7,
  },
  wartable: {
    die: "#c9a36a",
    dieHot: "#f3e6d2",
    ring: "#5c382c",
    presence: 0.68,
  },
};

export function paletteForTheme(theme: ThemeId): WeavePalette {
  if (theme === "scriptorium") return WEAVE_PALETTES.scriptorium;
  if (theme === "moonwell") return WEAVE_PALETTES.moonwell;
  if (theme === "wartable") return WEAVE_PALETTES.wartable;
  return WEAVE_PALETTES[""];
}

export const ROLL_IMPULSE_EVENT = "vault:roll-impulse";
export const FLOW_IMPULSE_EVENT = "vault:flow-impulse";

export type RollKind = "crit" | "fumble" | "normal";

export type RollImpulse = {
  kind: RollKind;
  label: string;
  total: number;
};

export type FlowImpulse = Partial<WeaveMood>;

export function dispatchRollImpulse(roll: RollImpulse): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<RollImpulse>(ROLL_IMPULSE_EVENT, { detail: roll }));
}

export function dispatchFlowImpulse(flow: FlowImpulse): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<FlowImpulse>(FLOW_IMPULSE_EVENT, { detail: flow }));
}

/** Dice answers land in the scene with different signatures. */
export function impulseForRoll(kind: RollKind): FlowImpulse {
  if (kind === "crit") return { edge: 0.55, flow: 2.2, camZ: -1.2, dim: 0.82 };
  if (kind === "fumble") return { edge: 0.18, flow: 0.2, camZ: 1.1, dim: 0.24 };
  return { edge: 0.4, flow: 1.35 };
}
