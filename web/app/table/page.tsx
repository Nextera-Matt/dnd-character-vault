"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { CallBar } from "@/components/table/CallBar";
import { InitiativePanel } from "@/components/table/InitiativePanel";
import { NpcPanel } from "@/components/table/NpcPanel";
import { RollTarget } from "@/components/table/RollTarget";
import { TableLog } from "@/components/table/TableLog";
import { TokenActions } from "@/components/table/TokenActions";
import { useTableCombat } from "@/components/table/useTableCombat";
import { ApiError, api } from "@/lib/api";
import { refetchOnReconnect } from "@/lib/sse";
import { sendCombatEdit, type CombatResult } from "@/lib/combat";
import { deriveCombat } from "@/lib/derive";
import type { NpcRecord } from "@/lib/monsters";
import { tokenHealth, visionFromDarkvision, type TokenHealth } from "@/lib/table-combat";
import {
  asScene,
  asToken,
  EMPTY_MAP_HEIGHT,
  EMPTY_MAP_WIDTH,
  GRID_SQUARE_DEFAULT,
  GRID_SQUARE_MAX,
  GRID_SQUARE_MIN,
  gridCellSize,
  normalizeGridSize,
  type DrawingRecord,
  type FogRecord,
  type HandoutRecord,
  type SceneRecord,
  type TokenRecord,
  type ToolId,
  type WallRecord,
} from "@/lib/table-types";
import type { CharacterPayload, MeUser, SessionCharacter, SessionRoll } from "@/lib/types";
import { visibilityPolygon, type Point } from "@/lib/vision";

const TOOLS: Array<{ id: ToolId; label: string; gm?: boolean }> = [
  { id: "select", label: "Select" },
  { id: "pan", label: "Pan" },
  { id: "measure", label: "Measure" },
  { id: "ping", label: "Ping" },
  { id: "pen", label: "Draw" },
  { id: "erase", label: "Erase" },
  { id: "fog", label: "Reveal", gm: true },
  { id: "wall", label: "Wall", gm: true },
  { id: "door", label: "Door", gm: true },
];

type Camera = { x: number; y: number; scale: number };

const MAP_SCALE_MIN = 0.2;
const MAP_SCALE_MAX = 4;
const MAP_NUDGE_PX = 96;
const TOKEN_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function isTokenImage(file: File): boolean {
  if (TOKEN_IMAGE_TYPES.has(file.type)) return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name);
}

function tokenNameFromFile(file: File): string {
  const base = file.name.replace(/\.[^.]+$/u, "").replace(/[_-]+/gu, " ").replace(/\s+/gu, " ").trim();
  return base.slice(0, 80) || "NPC";
}

function droppedFiles(event: React.DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

function zoomCamera(cam: Camera, px: number, py: number, factor: number) {
  const prev = cam.scale;
  const next = Math.min(MAP_SCALE_MAX, Math.max(MAP_SCALE_MIN, prev * factor));
  if (next === prev) return;
  const worldX = (px - cam.x) / prev;
  const worldY = (py - cam.y) / prev;
  cam.scale = next;
  cam.x = px - worldX * next;
  cam.y = py - worldY * next;
}

function MapControl({ label, onHold, children }: { label: string; onHold: () => void; children: string }) {
  return (
    <button
      type="button"
      className="btn map-pad pointer-events-auto"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onHold();
      }}
    >
      {children}
    </button>
  );
}

type MapSummary = { id: number; name: string; active: boolean; hasMap?: boolean };

function SceneBar({
  scene,
  scenes,
  isAdmin,
  toolLabel,
  onOpen,
}: {
  scene: SceneRecord | null;
  scenes: MapSummary[];
  isAdmin: boolean;
  toolLabel: string;
  onOpen: (id: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <strong>{scene?.name || "No map yet"}</strong>
      {isAdmin && scenes.length > 0 ? (
        <select className="theme-switch" value={scene?.id ?? ""} onChange={(event) => onOpen(Number(event.target.value))}>
          {scenes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {item.active ? " · players" : ""}
            </option>
          ))}
        </select>
      ) : null}
      <span className="text-sm text-[var(--ink-dim)]">{toolLabel}</span>
    </div>
  );
}

function TableInner() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get("id");
  const [me, setMe] = useState<MeUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [scenes, setScenes] = useState<MapSummary[]>([]);
  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [shownId, setShownId] = useState<number | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [tokenUpload, setTokenUpload] = useState(false);
  const [imageDrop, setImageDrop] = useState(false);
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [walls, setWalls] = useState<WallRecord[]>([]);
  const [drawings, setDrawings] = useState<DrawingRecord[]>([]);
  const [fog, setFog] = useState<FogRecord[]>([]);
  const [handouts, setHandouts] = useState<HandoutRecord[]>([]);
  const [party, setParty] = useState<SessionCharacter[]>([]);
  const [partyAmount, setPartyAmount] = useState("1");
  const [tool, setTool] = useState<ToolId>("select");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [gridDraft, setGridDraft] = useState("");
  const [appliedRolls, setAppliedRolls] = useState<Set<number>>(() => new Set());
  const applyingRoll = useRef(new Set<number>());
  const { npcs, encounter } = useTableCombat(sessionId, isAdmin, setError);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const camera = useRef<Camera>({ x: 40, y: 40, scale: 1 });
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const pan = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const draft = useRef<Point[]>([]);
  const measure = useRef<Point[] | null>(null);
  const pings = useRef<Array<{ x: number; y: number; until: number }>>([]);
  const images = useRef(new Map<string, HTMLImageElement>());
  const space = useRef(false);
  const removing = useRef(false);
  const uploadingToken = useRef(false);
  const adminRef = useRef(false);
  const meRef = useRef<MeUser | null>(null);
  meRef.current = me;
  const sceneRef = useRef<SceneRecord | null>(null);
  const viewingRef = useRef<number | null>(null);
  const tokensRef = useRef<TokenRecord[]>([]);
  const wallsRef = useRef<WallRecord[]>([]);
  const partyRef = useRef<SessionCharacter[]>([]);
  partyRef.current = party;
  const turnTokenId = encounter?.entries.find((entry) => entry.id === encounter.activeEntryId)?.tokenId ?? null;
  const turnRef = useRef<number | null>(null);
  turnRef.current = turnTokenId;
  adminRef.current = isAdmin;
  sceneRef.current = scene;
  tokensRef.current = tokens;
  wallsRef.current = walls;

  async function load() {
    if (!sessionId) return;
    const sceneQuery = viewingRef.current ? `?scene=${viewingRef.current}` : "";
    const table = await api<{
      isAdmin: boolean;
      scenes: MapSummary[];
      activeScene: Record<string, unknown> | null;
      scene?: Record<string, unknown> | null;
      tokens: Array<Record<string, unknown>>;
      walls: WallRecord[];
      drawings: DrawingRecord[];
      fogReveals: FogRecord[];
    }>(`/api/sessions/${sessionId}/table${sceneQuery}`);
    setIsAdmin(table.isAdmin);
    adminRef.current = table.isAdmin;
    setScenes(table.scenes);
    const shown = table.activeScene ? asScene(table.activeScene) : null;
    const board = table.scene ? asScene(table.scene) : shown;
    setShownId(shown?.id ?? null);
    setScene(board);
    if (viewingRef.current && (!board || board.id !== viewingRef.current)) viewingRef.current = board?.id ?? null;
    setTokens((table.tokens || []).map(asToken));
    setWalls(table.walls || []);
    setDrawings(table.drawings || []);
    setFog(table.fogReveals || []);
    const [notes, chars] = await Promise.all([
      api<{ handouts: HandoutRecord[] }>(`/api/sessions/${sessionId}/handouts`),
      api<{ characters: SessionCharacter[] }>(`/api/sessions/${sessionId}/characters`),
    ]);
    setHandouts(notes.handouts || []);
    setParty(chars.characters || []);
  }

  useEffect(() => {
    let cancelled = false;
    api<{ user: MeUser }>("/api/me")
      .then((data) => {
        if (!cancelled) setMe(data.user);
      })
      .catch(() => router.replace("/"));
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!sessionId || !me) return;
    load().catch((err: unknown) => {
      setError(err instanceof ApiError ? err.message : "Could not open the table.");
    });
  }, [sessionId, me]);

  useEffect(() => {
    if (!sessionId) return;
    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    refetchOnReconnect(source, () => {
      void load().catch((err: unknown) => console.error("Could not refresh the table after reconnect", err));
    });
    const read = (ev: Event) => {
      try {
        return JSON.parse((ev as MessageEvent).data as string) as Record<string, unknown>;
      } catch (err) {
        console.error("Could not read a table event", err);
        return null;
      }
    };
    const forOpenMap = (sceneId: number) => sceneRef.current == null || sceneRef.current.id === sceneId;
    source.addEventListener("token", (ev) => {
      const message = read(ev);
      if (!message || typeof message.token !== "object" || !message.token) return;
      const token = asToken(message.token as Record<string, unknown>);
      if (!forOpenMap(token.sceneId)) return;
      if (token.layer === "gm" && !adminRef.current) return;
      setTokens((prev) => {
        const exists = prev.some((item) => item.id === token.id);
        return exists ? prev.map((item) => (item.id === token.id ? token : item)) : [...prev, token];
      });
    });
    source.addEventListener("token-removed", (ev) => {
      const message = read(ev);
      const id = Number(message?.tokenId);
      if (!Number.isFinite(id)) return;
      setTokens((prev) => prev.filter((item) => item.id !== id));
      setSelected((current) => (current === id ? null : current));
    });
    source.addEventListener("wall", (ev) => {
      const message = read(ev);
      const wall = message?.wall as WallRecord | undefined;
      if (!wall || !forOpenMap(wall.sceneId)) return;
      setWalls((prev) => (prev.some((item) => item.id === wall.id) ? prev.map((item) => (item.id === wall.id ? wall : item)) : [...prev, wall]));
    });
    source.addEventListener("wall-removed", (ev) => {
      const id = Number(read(ev)?.wallId);
      setWalls((prev) => prev.filter((item) => item.id !== id));
    });
    source.addEventListener("drawing", (ev) => {
      const drawing = read(ev)?.drawing as DrawingRecord | undefined;
      if (!drawing || !forOpenMap(drawing.sceneId)) return;
      if (drawing.layer === "gm" && !adminRef.current) return;
      setDrawings((prev) => (prev.some((item) => item.id === drawing.id) ? prev : [...prev, drawing]));
    });
    source.addEventListener("drawing-removed", (ev) => {
      const id = Number(read(ev)?.drawingId);
      setDrawings((prev) => prev.filter((item) => item.id !== id));
    });
    source.addEventListener("fog", (ev) => {
      const reveal = read(ev)?.fog as FogRecord | undefined;
      if (!reveal || !forOpenMap(reveal.sceneId)) return;
      setFog((prev) => (prev.some((item) => item.id === reveal.id) ? prev : [...prev, reveal]));
    });
    source.addEventListener("fog-removed", (ev) => {
      const id = Number(read(ev)?.fogId);
      setFog((prev) => prev.filter((item) => item.id !== id));
    });
    source.addEventListener("ping", (ev) => {
      const ping = read(ev)?.ping as { x?: number; y?: number; sceneId?: number } | undefined;
      if (!ping || typeof ping.x !== "number" || typeof ping.y !== "number") return;
      if (typeof ping.sceneId === "number" && !forOpenMap(ping.sceneId)) return;
      pings.current.push({ x: ping.x, y: ping.y, until: performance.now() + 2500 });
    });
    source.addEventListener("scene", () => {
      void load().catch((err: unknown) => console.error("Could not refresh the scene", err));
    });
    source.addEventListener("members-changed", () => {
      void load().catch((err: unknown) => console.error("Could not refresh after a role change", err));
    });
    source.addEventListener("character", (ev) => {
      const message = read(ev);
      const character = message?.character as SessionCharacter | undefined;
      if (!character || typeof character.id !== "number") return;
      setParty((prev) => {
        const mine = prev.find((item) => item.id === character.id);
        const next = { ...character, isOwner: mine?.isOwner ?? character.ownerId === meRef.current?.id };
        return prev.some((item) => item.id === character.id)
          ? prev.map((item) => (item.id === character.id ? { ...item, ...next } : item))
          : [next, ...prev];
      });
    });
    source.addEventListener("handout-changed", () => {
      api<{ handouts: HandoutRecord[] }>(`/api/sessions/${sessionId}/handouts`)
        .then((notes) => setHandouts(notes.handouts || []))
        .catch((err: unknown) => console.error("Could not refresh handouts", err));
    });
    return () => source.close();
  }, [sessionId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let frame = 0;
    const draw = () => {
      const parent = canvas.parentElement;
      // Bitmap matches the laid-out box so CSS cannot stretch a cell into a rectangle.
      const width = Math.max(1, Math.floor(canvas.clientWidth || parent?.clientWidth || 800));
      const height = Math.max(1, Math.floor(canvas.clientHeight || parent?.clientHeight || 600));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const cam = camera.current;
      const current = sceneRef.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#0e0d0b";
      ctx.fillRect(0, 0, width, height);
      ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.x, cam.y);
      const map = current?.mapUrl ? imageFor(current.mapUrl) : null;
      if (map?.complete && map.naturalWidth) ctx.drawImage(map, 0, 0);
      const bounds = mapBounds(current);
      const cell = gridCellSize(current?.gridSize ?? GRID_SQUARE_DEFAULT, bounds.w, bounds.h).width;
      const ox = current?.gridOffsetX ?? 0;
      const oy = current?.gridOffsetY ?? 0;
      ctx.strokeStyle = "rgba(212,160,84,0.28)";
      ctx.lineWidth = 1 / cam.scale;
      ctx.beginPath();
      if (cell > 0) {
        for (let x = positiveMod(ox, cell); x < bounds.w; x += cell) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, bounds.h);
        }
        for (let y = positiveMod(oy, cell); y < bounds.h; y += cell) {
          ctx.moveTo(0, y);
          ctx.lineTo(bounds.w, y);
        }
      }
      ctx.stroke();
      for (const drawing of drawings) strokePoints(ctx, drawing.points, drawing.color, drawing.width / cam.scale);
      for (const wall of wallsRef.current) {
        ctx.beginPath();
        ctx.moveTo(wall.x1, wall.y1);
        ctx.lineTo(wall.x2, wall.y2);
        ctx.strokeStyle = wall.door ? (wall.open ? "#8faf72" : "#d4a054") : "#f4f0e8";
        ctx.lineWidth = (wall.door ? 3 : 2) / cam.scale;
        ctx.stroke();
      }
      for (const token of tokensRef.current) {
        drawToken(ctx, token, cell, images.current, token.id === selected, token.id === turnRef.current, tokenHealth(token, partyRef.current));
      }
      if (draft.current.length) strokePoints(ctx, draft.current, "#d4654f", 2 / cam.scale);
      if (measure.current && measure.current.length === 2) {
        strokePoints(ctx, measure.current, "#8faf72", 2 / cam.scale);
        const [a, b] = measure.current;
        const squares = cell > 0 ? Math.hypot(b[0] - a[0], b[1] - a[1]) / cell : 0;
        ctx.fillStyle = "#f4f0e8";
        ctx.font = `${14 / cam.scale}px sans-serif`;
        ctx.fillText(`${squares.toFixed(1)} sq · ${Math.round(squares * 5)} ft`, b[0] + 8, b[1]);
      }
      const now = performance.now();
      pings.current = pings.current.filter((ping) => ping.until > now);
      for (const ping of pings.current) {
        ctx.beginPath();
        ctx.arc(ping.x, ping.y, 18 / cam.scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#d4654f";
        ctx.lineWidth = 3 / cam.scale;
        ctx.stroke();
      }
      if (current?.lighting === "dark" && !adminRef.current) {
        const mask = document.createElement("canvas");
        mask.width = width;
        mask.height = height;
        const mctx = mask.getContext("2d");
        if (mctx) {
          mctx.setTransform(cam.scale, 0, 0, cam.scale, cam.x, cam.y);
          mctx.fillStyle = "rgba(0,0,0,0.94)";
          mctx.fillRect(-5000, -5000, 20000, 20000);
          mctx.globalCompositeOperation = "destination-out";
          mctx.fillStyle = "#000";
          for (const reveal of fog) fillPoly(mctx, reveal.polygon);
          for (const token of tokensRef.current) {
            if (token.ownerUserId !== me?.id) continue;
            const radius = (token.vision === "none" ? token.lightBright || token.lightDim : token.visionRadius) * cell;
            if (radius <= 0) continue;
            fillPoly(mctx, visibilityPolygon(token.x, token.y, radius, wallsRef.current));
          }
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(mask, 0, 0);
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [drawings, fog, me?.id, selected, walls, tokens, scene]);

  function worldPoint(event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    const cam = camera.current;
    return [(event.clientX - rect.left - cam.x) / cam.scale, (event.clientY - rect.top - cam.y) / cam.scale];
  }

  function tokenAt(point: Point): TokenRecord | null {
    const bounds = mapBounds(scene);
    const cell = gridCellSize(scene?.gridSize ?? GRID_SQUARE_DEFAULT, bounds.w, bounds.h).width;
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      const token = tokens[i];
      const radius = (token.size * cell) / 2;
      if (Math.hypot(point[0] - token.x, point[1] - token.y) <= radius) return token;
    }
    return null;
  }

  async function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!scene) return;
    const point = worldPoint(event);
    const panning = tool === "pan" || space.current || event.button === 1;
    if (panning) {
      pan.current = { x: event.clientX, y: event.clientY, cx: camera.current.x, cy: camera.current.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === "select") {
      const token = tokenAt(point);
      setSelected(token?.id ?? null);
      if (token && (isAdmin || token.ownerUserId === me?.id)) {
        drag.current = { id: token.id, dx: point[0] - token.x, dy: point[1] - token.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (tool === "measure") {
      measure.current = [point, point];
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === "erase" && sessionId) {
      const hit = nearestDrawing(point, drawings, 14 / camera.current.scale);
      if (hit) {
        if (!isAdmin && hit.userId !== me?.id) {
          setError("You can only erase your own lines.");
          return;
        }
        setError("");
        await api(`/api/sessions/${sessionId}/drawings/${hit.id}`, { method: "DELETE" }).catch((err: unknown) =>
          setError(err instanceof ApiError ? err.message : "Could not erase that line."),
        );
        return;
      }
      if (isAdmin) {
        const wall = nearestWall(point, walls, 14 / camera.current.scale);
        if (wall) {
          setError("");
          await api(`/api/sessions/${sessionId}/walls/${wall.id}`, { method: "DELETE" }).catch((err: unknown) =>
            setError(err instanceof ApiError ? err.message : "Could not erase that wall."),
          );
        }
      }
      return;
    }
    if (tool === "ping" && sessionId) {
      await api(`/api/sessions/${sessionId}/ping`, {
        method: "POST",
        body: JSON.stringify({ sceneId: scene.id, x: point[0], y: point[1] }),
      });
      return;
    }
    if (tool === "pen" || tool === "fog" || tool === "wall" || tool === "door") {
      draft.current = tool === "pen" || tool === "wall" || tool === "door" ? [point, point] : [...draft.current, point];
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (pan.current) {
      camera.current.x = pan.current.cx + (event.clientX - pan.current.x);
      camera.current.y = pan.current.cy + (event.clientY - pan.current.y);
      return;
    }
    const point = worldPoint(event);
    if (drag.current) {
      const { id, dx, dy } = drag.current;
      setTokens((prev) => prev.map((token) => (token.id === id ? { ...token, x: point[0] - dx, y: point[1] - dy } : token)));
      return;
    }
    if (measure.current) measure.current = [measure.current[0], point];
    if ((tool === "pen" || tool === "wall" || tool === "door") && draft.current.length) {
      const next = draft.current.slice();
      next[next.length - 1] = point;
      if (tool === "pen" && next.length < 2000) next.push(point);
      draft.current = next;
    }
  }

  async function onPointerUp() {
    pan.current = null;
    const moved = drag.current;
    drag.current = null;
    if (moved && sessionId) {
      const token = tokensRef.current.find((item) => item.id === moved.id);
      if (token) {
        await api(`/api/sessions/${sessionId}/tokens/${token.id}`, {
          method: "PATCH",
          body: JSON.stringify({ x: token.x, y: token.y }),
        }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not move that token."));
      }
    }
    if (tool === "measure") measure.current = null;
    if (!sessionId || !scene) return;
    if (tool === "pen" && draft.current.length > 1) {
      const points = draft.current;
      draft.current = [];
      await api(`/api/sessions/${sessionId}/drawings`, {
        method: "POST",
        body: JSON.stringify({ sceneId: scene.id, layer: "player", color: "#d4654f", width: 3, points }),
      }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not save the drawing."));
    }
    if ((tool === "wall" || tool === "door") && draft.current.length >= 2) {
      const [a, b] = [draft.current[0], draft.current[draft.current.length - 1]];
      draft.current = [];
      await api(`/api/sessions/${sessionId}/walls`, {
        method: "POST",
        body: JSON.stringify({ sceneId: scene.id, x1: a[0], y1: a[1], x2: b[0], y2: b[1], door: tool === "door", open: false }),
      }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not save the wall."));
    }
  }

  async function finishFog() {
    if (!sessionId || !scene || draft.current.length < 3) return;
    const polygon = draft.current;
    draft.current = [];
    await api(`/api/sessions/${sessionId}/fog`, {
      method: "POST",
      body: JSON.stringify({ sceneId: scene.id, polygon }),
    }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not save the reveal."));
  }

  async function createScene() {
    if (!sessionId) return;
    const name = window.prompt("Map name", "Map");
    if (!name) return;
    const created = await api<{ scene: { id: number } }>(`/api/sessions/${sessionId}/scenes`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    viewingRef.current = created.scene.id;
    camera.current = { x: 40, y: 40, scale: 1 };
    await load();
  }

  function openScene(sceneId: number) {
    if (sceneRef.current?.id !== sceneId) camera.current = { x: 40, y: 40, scale: 1 };
    viewingRef.current = sceneId;
    return load();
  }

  async function activate(sceneId: number) {
    if (!sessionId) return;
    viewingRef.current = sceneId;
    await api(`/api/sessions/${sessionId}/scenes/${sceneId}`, {
      method: "PATCH",
      body: JSON.stringify({ active: true }),
    });
    await load();
  }

  async function saveMapName() {
    if (!sessionId || !scene) return;
    const name = nameDraft.trim();
    if (!name || name === scene.name) {
      setNameDraft(scene?.name ?? "");
      return;
    }
    await api(`/api/sessions/${sessionId}/scenes/${scene.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    await load();
  }

  async function deleteScene() {
    if (!sessionId || !scene) return;
    if (!window.confirm(`Delete ${scene.name}? Tokens on this map are removed.`)) return;
    const id = scene.id;
    await api(`/api/sessions/${sessionId}/scenes/${id}`, { method: "DELETE" });
    if (viewingRef.current === id) viewingRef.current = null;
    camera.current = { x: 40, y: 40, scale: 1 };
    await load();
  }

  async function uploadMap(file: File) {
    if (!sessionId || !scene) return;
    setUploading(true);
    setError("");
    try {
      const body = new FormData();
      body.set("map", file);
      await api(`/api/sessions/${sessionId}/scenes/${scene.id}/map`, { method: "POST", body });
      await load();
    } finally {
      setUploading(false);
    }
  }

  function rememberToken(raw: Record<string, unknown>) {
    const next = asToken(raw);
    setTokens((prev) => (prev.some((item) => item.id === next.id) ? prev.map((item) => (item.id === next.id ? next : item)) : [...prev, next]));
    return next;
  }

  async function uploadTokenImage(tokenId: number, file: File) {
    if (!sessionId) return;
    const body = new FormData();
    body.set("image", file);
    const saved = await api<{ token: Record<string, unknown> }>(`/api/sessions/${sessionId}/tokens/${tokenId}/image`, {
      method: "POST",
      body,
    });
    rememberToken(saved.token);
  }

  async function withTokenUpload(action: () => Promise<void>) {
    if (!sessionId || uploadingToken.current) return;
    uploadingToken.current = true;
    setTokenUpload(true);
    setError("");
    try {
      await action();
    } catch (err) {
      console.error("Could not set a token image", { message: err instanceof Error ? err.message : String(err) });
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not set that token image.");
    } finally {
      uploadingToken.current = false;
      setTokenUpload(false);
    }
  }

  function addNpcFromImage(file: File) {
    if (!sessionId || !scene) return;
    if (!isTokenImage(file)) {
      setError("Only JPEG, PNG, and WebP images are allowed.");
      return;
    }
    const name = window.prompt("NPC name", tokenNameFromFile(file));
    if (!name || !name.trim()) return;
    const [x, y] = viewCenter();
    void withTokenUpload(async () => {
      const created = await api<{ token: Record<string, unknown> }>(`/api/sessions/${sessionId}/tokens`, {
        method: "POST",
        body: JSON.stringify({ sceneId: scene.id, name: name.trim(), x, y, size: 1, color: "#b5523b" }),
      });
      const token = rememberToken(created.token);
      setSelected(token.id);
      await uploadTokenImage(token.id, file);
    });
  }

  function worldFromClient(clientX: number, clientY: number): Point {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const cam = camera.current;
    if (!rect) return [0, 0];
    return [(clientX - rect.left - cam.x) / cam.scale, (clientY - rect.top - cam.y) / cam.scale];
  }

  function onMapDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (!scene || !droppedFiles(event)) return;
    event.preventDefault();
    setImageDrop(true);
  }

  function onMapDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!droppedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onMapDragLeave(event: React.DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setImageDrop(false);
  }

  function onMapDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setImageDrop(false);
    if (!sessionId || !scene) return;
    const file = Array.from(event.dataTransfer.files).find(isTokenImage);
    if (!file) {
      setError("Only JPEG, PNG, and WebP images are allowed.");
      return;
    }
    const point = worldFromClient(event.clientX, event.clientY);
    if (isAdmin) {
      void withTokenUpload(async () => {
        const created = await api<{ token: Record<string, unknown> }>(`/api/sessions/${sessionId}/tokens`, {
          method: "POST",
          body: JSON.stringify({
            sceneId: scene.id,
            name: tokenNameFromFile(file),
            x: point[0],
            y: point[1],
            size: 1,
            color: "#b5523b",
          }),
        });
        const token = rememberToken(created.token);
        setSelected(token.id);
        await uploadTokenImage(token.id, file);
      });
      return;
    }
    const hit = tokenAt(point);
    if (!hit || hit.ownerUserId !== me?.id) {
      setError("Drop the image on your own token.");
      return;
    }
    void withTokenUpload(() => uploadTokenImage(hit.id, file));
  }

  async function partyHp(character: SessionCharacter, sign: 1 | -1) {
    if (!sessionId) return;
    const amount = Math.trunc(Number(partyAmount));
    const size = Number.isFinite(amount) && amount > 0 ? Math.min(amount, 999) : 1;
    try {
      const saved: CombatResult = await sendCombatEdit(sessionId, character, { hpChange: sign * size });
      setParty((prev) => prev.map((item) => (item.id === character.id ? { ...item, ...saved } : item)));
      setError("");
    } catch (err) {
      console.error("Combat edit failed", { characterId: character.id, err });
      setError(err instanceof ApiError ? err.message : "Could not update HP.");
    }
  }

  function viewCenter(): Point {
    const cam = camera.current;
    const canvas = canvasRef.current;
    return [((canvas?.width ?? 800) / 2 - cam.x) / cam.scale, ((canvas?.height ?? 600) / 2 - cam.y) / cam.scale];
  }

  // A character's token sees as far as the sheet's darkvision.
  async function sheetVision(character: SessionCharacter): Promise<Partial<TokenRecord>> {
    try {
      const payload = await api<CharacterPayload>(`/api/characters/${character.id}`);
      return visionFromDarkvision(deriveCombat(payload.data).darkvision);
    } catch (err) {
      console.error("Could not read darkvision for a new token", { characterId: character.id, err });
      return {};
    }
  }

  async function addToken(character?: SessionCharacter): Promise<TokenRecord | null> {
    if (!sessionId || !scene) return null;
    const [x, y] = viewCenter();
    const vision = character ? await sheetVision(character) : {};
    const created = await api<{ token: Record<string, unknown> }>(`/api/sessions/${sessionId}/tokens`, {
      method: "POST",
      body: JSON.stringify({
        sceneId: scene.id,
        name: character?.name || me?.displayName || "Token",
        characterId: character?.id,
        x,
        y,
        size: 1,
        color: "#d4a054",
        ...vision,
      }),
    });
    const token = rememberToken(created.token);
    setSelected(token.id);
    return token;
  }

  function setCharacterTokenImage(character: SessionCharacter, file: File) {
    if (!isTokenImage(file)) {
      setError("Only JPEG, PNG, and WebP images are allowed.");
      return;
    }
    void withTokenUpload(async () => {
      const existing = tokensRef.current.find((token) => token.characterId === character.id) ?? null;
      const token = existing ?? (await addToken(character));
      if (!token) return;
      setSelected(token.id);
      await uploadTokenImage(token.id, file);
    });
  }

  async function placeNpc(npc: NpcRecord) {
    if (!sessionId || !scene) return;
    const [x, y] = viewCenter();
    const count = tokensRef.current.filter((token) => token.npcId === npc.id).length;
    try {
      await api(`/api/sessions/${sessionId}/tokens`, {
        method: "POST",
        body: JSON.stringify({ sceneId: scene.id, npcId: npc.id, name: count ? `${npc.name} ${count + 1}` : npc.name, x, y, size: 1, color: "#b5523b" }),
      });
      setError("");
    } catch (err) {
      console.error("Could not place an NPC", { npcId: npc.id, err });
      setError(err instanceof ApiError ? err.message : "Could not place that NPC.");
    }
  }

  async function applyDamage(roll: SessionRoll, target: TokenRecord) {
    if (!sessionId || roll.applied || appliedRolls.has(roll.id) || applyingRoll.current.has(roll.id)) return;
    applyingRoll.current.add(roll.id);
    try {
      const saved = await api<{ token?: Record<string, unknown>; character?: CombatResult & { id: number } }>(
        `/api/sessions/${sessionId}/rolls/${roll.id}/apply`,
        { method: "POST" },
      );
      if (saved.token) {
        const next = asToken(saved.token);
        setTokens((prev) => prev.map((item) => (item.id === next.id ? next : item)));
      }
      if (saved.character) {
        const character = saved.character;
        setParty((prev) => prev.map((item) => (item.id === character.id ? { ...item, ...character } : item)));
      }
      setAppliedRolls((prev) => new Set(prev).add(roll.id));
      setError("");
    } catch (err) {
      // 409 means this roll was already subtracted. Any other failure, including a
      // version conflict on the sheet, leaves the button ready to try again.
      if (err instanceof ApiError && err.status === 409) {
        setAppliedRolls((prev) => new Set(prev).add(roll.id));
        setError("");
        return;
      }
      console.error("Could not apply damage", { rollId: roll.id, tokenId: target.id, err });
      setError(err instanceof ApiError ? err.message : "Could not apply that damage.");
    } finally {
      applyingRoll.current.delete(roll.id);
    }
  }

  async function saveToken(patch: Partial<TokenRecord>) {
    if (!sessionId || selected == null) return;
    await api(`/api/sessions/${sessionId}/tokens/${selected}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async function removeToken() {
    if (!sessionId || selected == null || removing.current) return;
    const id = selected;
    removing.current = true;
    try {
      await api(`/api/sessions/${sessionId}/tokens/${id}`, { method: "DELETE" });
      setTokens((prev) => prev.filter((item) => item.id !== id));
      setSelected((current) => (current === id ? null : current));
    } finally {
      removing.current = false;
    }
  }

  async function addHandout() {
    if (!sessionId) return;
    const title = window.prompt("Handout title");
    if (!title) return;
    const body = window.prompt("Handout text") || "";
    await api(`/api/sessions/${sessionId}/handouts`, {
      method: "POST",
      body: JSON.stringify({ title, body, audience: "session" }),
    });
    await load();
  }

  useEffect(() => {
    setGridDraft(scene ? String(scene.gridSize) : "");
    setNameDraft(scene?.name ?? "");
  }, [scene?.id, scene?.gridSize, scene?.name]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // React registers onWheel as passive, so preventDefault there does not
    // stop a pinch or ctrl/cmd+wheel from zooming the browser page.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = (canvasRef.current ?? map).getBoundingClientRect();
      const factor = event.deltaY > 0 ? 0.9 : event.deltaY < 0 ? 1.1 : 1;
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      zoomCamera(camera.current, px, py, factor);
    };
    const stopGesture = (event: Event) => {
      event.preventDefault();
    };
    map.addEventListener("wheel", onWheel, { passive: false, capture: true });
    map.addEventListener("gesturestart", stopGesture, { passive: false, capture: true });
    map.addEventListener("gesturechange", stopGesture, { passive: false, capture: true });
    return () => {
      map.removeEventListener("wheel", onWheel, { capture: true });
      map.removeEventListener("gesturestart", stopGesture, { capture: true });
      map.removeEventListener("gesturechange", stopGesture, { capture: true });
    };
  }, []);

  function viewSize(): { width: number; height: number } {
    const canvas = canvasRef.current;
    return { width: canvas?.clientWidth ?? 800, height: canvas?.clientHeight ?? 600 };
  }

  function zoomBy(factor: number) {
    const { width, height } = viewSize();
    zoomCamera(camera.current, width / 2, height / 2, factor);
  }

  function nudge(x: number, y: number) {
    camera.current.x += x;
    camera.current.y += y;
  }

  function fitMap() {
    const { width, height } = viewSize();
    const bounds = mapBounds(sceneRef.current);
    const pad = 24;
    const scale = Math.min(
      MAP_SCALE_MAX,
      Math.max(MAP_SCALE_MIN, Math.min((width - pad * 2) / bounds.w, (height - pad * 2) / bounds.h)),
    );
    camera.current = {
      scale,
      x: (width - bounds.w * scale) / 2,
      y: (height - bounds.h * scale) / 2,
    };
  }

  function holdMapControl(action: () => void) {
    action();
    const repeat = window.setTimeout(() => {
      const timer = window.setInterval(action, 70);
      const stopRepeat = () => window.clearInterval(timer);
      window.addEventListener("pointerup", stopRepeat, { once: true });
      window.addEventListener("pointercancel", stopRepeat, { once: true });
    }, 220);
    const stop = () => window.clearTimeout(repeat);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }

  async function saveGrid() {
    if (!sessionId || !scene) return;
    if (gridDraft.trim() === String(scene.gridSize)) {
      setGridDraft(String(scene.gridSize));
      return;
    }
    const normalized = normalizeGridSize(gridDraft);
    if (normalized === null) {
      setGridDraft(String(scene.gridSize));
      setError(`Squares must be a whole number from ${GRID_SQUARE_MIN} to ${GRID_SQUARE_MAX}.`);
      return;
    }
    try {
      const result = await api<{ scene?: Record<string, unknown> }>(`/api/sessions/${sessionId}/scenes/${scene.id}`, {
        method: "PATCH",
        body: JSON.stringify({ gridSize: normalized }),
      });
      const returned = result?.scene ? asScene(result.scene) : null;
      if (!returned || returned.gridSize !== normalized) {
        const saved = returned?.gridSize ?? scene.gridSize;
        if (returned) setScene(returned);
        setGridDraft(String(saved));
        setError("The server kept the previous square count. Copy the updated table API onto the server before a new grid can be saved.");
        return;
      }
      setScene(returned);
      setGridDraft(String(returned.gridSize));
      setError("");
    } catch (err: unknown) {
      setGridDraft(String(scene.gridSize));
      if (err instanceof ApiError && /nothing to update/i.test(err.message)) {
        setError("The server did not store the square count. Copy the updated table API onto the server before a new grid can be saved.");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Could not save the square count.");
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (event.key === " ") space.current = true;
      if (event.key === "Escape") {
        setTool("select");
        draft.current = [];
      }
      if (event.key === "Enter" && tool === "fog") void finishFog();
    };
    const up = (event: KeyboardEvent) => {
      if (event.key === " ") space.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", up);
    };
  }, [tool, scene, sessionId]);

  const chosen = tokens.find((token) => token.id === selected) || null;
  const visibleTools = TOOLS.filter((item) => !item.gm || isAdmin);

  return (
    <div className="flex h-screen flex-col">
      <TopBar name={me?.displayName} isSiteAdmin={me?.isSiteAdmin} backHref={sessionId ? `/session/?id=${sessionId}` : "/vault/"} backLabel="Session" />
      <div className="relative z-20 border-b border-[var(--hairline)]">
        {sessionId && me ? (
          <CallBar sessionId={sessionId} meId={me.id} isGm={isAdmin}>
            <SceneBar scene={scene} scenes={scenes} isAdmin={isAdmin} toolLabel={visibleTools.find((item) => item.id === tool)?.label || ""} onOpen={(id) => void openScene(id)} />
          </CallBar>
        ) : (
          <div className="px-3 py-2">
            <SceneBar scene={scene} scenes={scenes} isAdmin={isAdmin} toolLabel={visibleTools.find((item) => item.id === tool)?.label || ""} onOpen={(id) => void openScene(id)} />
          </div>
        )}
      </div>
      {error ? <p className="px-3 py-1 text-sm text-[var(--danger)]">{error}</p> : null}
      <div className="flex min-h-0 flex-1 flex-col">
        <nav className="flex flex-wrap gap-1 border-b border-[var(--hairline)] p-2">
          {visibleTools.map((item) => (
            <button key={item.id} type="button" className={`btn ${tool === item.id ? "btn-primary" : ""}`} onClick={() => setTool(item.id)}>
              {item.label}
            </button>
          ))}
          {tool === "fog" ? (
            <button type="button" className="btn" onClick={() => void finishFog()}>
              Close reveal
            </button>
          ) : null}
        </nav>
        <div className="flex min-h-0 flex-1">
        <div
          ref={mapRef}
          className="relative min-w-0 flex-1 touch-none"
          onDragEnter={onMapDragEnter}
          onDragOver={onMapDragOver}
          onDragLeave={onMapDragLeave}
          onDrop={onMapDrop}
        >
          <canvas
            ref={canvasRef}
            className="block h-full w-full touch-none"
            onPointerDown={(event) => void onPointerDown(event)}
            onPointerMove={onPointerMove}
            onPointerUp={() => void onPointerUp()}
            onDoubleClick={(event) => {
              const token = tokenAt(worldPoint(event));
              if (token?.characterId) window.open(`/sheet/?id=${token.characterId}`, "_blank", "noopener");
            }}
          />
          <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-end gap-2">
            <div className="grid grid-cols-3 gap-1">
              <span />
              <MapControl label="Pan up" onHold={() => holdMapControl(() => nudge(0, MAP_NUDGE_PX))}>↑</MapControl>
              <span />
              <MapControl label="Pan left" onHold={() => holdMapControl(() => nudge(MAP_NUDGE_PX, 0))}>←</MapControl>
              <MapControl label="Fit map" onHold={fitMap}>Fit</MapControl>
              <MapControl label="Pan right" onHold={() => holdMapControl(() => nudge(-MAP_NUDGE_PX, 0))}>→</MapControl>
              <span />
              <MapControl label="Pan down" onHold={() => holdMapControl(() => nudge(0, -MAP_NUDGE_PX))}>↓</MapControl>
              <span />
            </div>
            <div className="flex flex-col gap-1">
              <MapControl label="Zoom in" onHold={() => holdMapControl(() => zoomBy(1.2))}>+</MapControl>
              <MapControl label="Zoom out" onHold={() => holdMapControl(() => zoomBy(1 / 1.2))}>−</MapControl>
            </div>
          </div>
          {imageDrop && scene ? (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-[var(--gold-dim)] bg-[color-mix(in_srgb,var(--bg)_55%,transparent)]">
              <p className="surface px-4 py-2 text-sm">
                {isAdmin ? "Drop to place an NPC." : "Drop on your token to set its image."}
              </p>
            </div>
          ) : null}
          {!scene ? (
            <div className="absolute inset-0 flex items-center justify-center">
              {isAdmin ? (
                <button type="button" className="btn btn-primary" onClick={() => void createScene()}>
                  Create a map
                </button>
              ) : (
                <p className="text-[var(--ink-dim)]">The GM has not opened a map yet.</p>
              )}
            </div>
          ) : null}
        </div>
        <aside className="flex w-80 min-h-0 flex-col border-l border-[var(--hairline)]">
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          {isAdmin && scene ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Maps</span>
                <button type="button" className="btn" onClick={() => void createScene()}>
                  New map
                </button>
              </div>
              <ul className="flex flex-col gap-1">
                {scenes.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`btn w-full text-left ${item.id === scene.id ? "btn-primary" : ""}`}
                      onClick={() => void openScene(item.id)}
                    >
                      {item.name}
                      {item.active ? " · players" : ""}
                      {item.hasMap === false ? " · no image" : ""}
                    </button>
                  </li>
                ))}
              </ul>
              <label className="text-sm text-[var(--ink-dim)]">
                Name
                <input
                  className="field-input"
                  value={nameDraft}
                  maxLength={80}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onBlur={() => {
                    void saveMapName().catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not rename the map."));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              </label>
              <label className={`btn cursor-pointer ${uploading ? "pointer-events-none opacity-40" : ""}`}>
                {uploading ? "Uploading…" : scene.mapUrl ? "Replace map" : "Upload map"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void uploadMap(file).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Upload failed."));
                  }}
                />
              </label>
              {scene.id === shownId ? (
                <p className="text-sm text-[var(--ink-dim)]">Players are on this map.</p>
              ) : (
                <button type="button" className="btn" onClick={() => void activate(scene.id).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not show this map."))}>
                  Show to players
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void deleteScene().catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not delete the map."))}
              >
                Delete map
              </button>
              <button type="button" className="btn" onClick={() => void addToken()}>
                Add token
              </button>
              <label className={`btn cursor-pointer ${tokenUpload ? "pointer-events-none opacity-40" : ""}`}>
                {tokenUpload ? "Uploading…" : "Add NPC from image"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={tokenUpload}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) addNpcFromImage(file);
                  }}
                />
              </label>
              <p className="text-sm text-[var(--ink-dim)]">Or drop an image on the map to place an NPC, including on top of another token.</p>
              <label className="text-sm text-[var(--ink-dim)]">
                Squares
                <input
                  className="field-input"
                  type="number"
                  min={GRID_SQUARE_MIN}
                  max={GRID_SQUARE_MAX}
                  step={1}
                  value={gridDraft}
                  onChange={(event) => setGridDraft(event.target.value)}
                  onBlur={() => {
                    void saveGrid();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              </label>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void api(`/api/sessions/${sessionId}/scenes/${scene.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ lighting: scene.lighting === "dark" ? "day" : "dark" }),
                  }).then(() => load());
                }}
              >
                {scene.lighting === "dark" ? "Daylight" : "Darkness"}
              </button>
            </div>
          ) : null}
          {chosen ? (
            <div className="surface p-3 text-sm">
              <div className="font-medium">{chosen.name}</div>
              {isAdmin ? (
                <label className="mt-2 block text-[var(--ink-dim)]">
                  Name
                  <input
                    className="field-input mt-1 w-full"
                    defaultValue={chosen.name}
                    key={`${chosen.id}-${chosen.name}`}
                    maxLength={80}
                    onBlur={(event) => {
                      const name = event.target.value.trim();
                      if (name && name !== chosen.name) {
                        void saveToken({ name }).catch((err: unknown) =>
                          setError(err instanceof ApiError ? err.message : "Could not rename that token."),
                        );
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                </label>
              ) : null}
              {isAdmin || chosen.ownerUserId === me?.id ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <label className={`btn cursor-pointer ${tokenUpload ? "pointer-events-none opacity-40" : ""}`}>
                    {tokenUpload ? "Uploading…" : chosen.imageUrl ? "Replace image" : "Token image"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={tokenUpload}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        if (!isTokenImage(file)) {
                          setError("Only JPEG, PNG, and WebP images are allowed.");
                          return;
                        }
                        void withTokenUpload(() => uploadTokenImage(chosen.id, file));
                      }}
                    />
                  </label>
                  {chosen.imageUrl ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={tokenUpload}
                      onClick={() => {
                        if (!sessionId) return;
                        void withTokenUpload(async () => {
                          const saved = await api<{ token: Record<string, unknown> }>(
                            `/api/sessions/${sessionId}/tokens/${chosen.id}/image`,
                            { method: "DELETE" },
                          );
                          rememberToken(saved.token);
                        });
                      }}
                    >
                      Remove image
                    </button>
                  ) : null}
                </div>
              ) : null}
              {chosen.characterId ? (
                <a className="btn mt-2 inline-block" href={`/sheet/?id=${chosen.characterId}`} target="_blank" rel="noreferrer">
                  Open sheet
                </a>
              ) : null}
              {isAdmin || chosen.ownerUserId === me?.id ? (
                <button
                  type="button"
                  className="btn mt-2"
                  onClick={() => {
                    void removeToken().catch((err: unknown) =>
                      setError(err instanceof ApiError ? err.message : "Could not remove that pin."),
                    );
                  }}
                >
                  Remove
                </button>
              ) : null}
              <p className="text-[var(--ink-dim)]">{status}</p>
              {isAdmin ? (
                <label className="mt-2 block">
                  Vision
                  <select
                    className="theme-switch mt-1 w-full"
                    value={chosen.vision}
                    onChange={(event) => {
                      const vision = event.target.value as TokenRecord["vision"];
                      setStatus("");
                      void saveToken({ vision, visionRadius: vision === "none" ? 0 : 12 }).catch((err: unknown) =>
                        setError(err instanceof ApiError ? err.message : "Could not update vision."),
                      );
                    }}
                  >
                    <option value="none">None</option>
                    <option value="normal">Normal</option>
                    <option value="darkvision">Darkvision</option>
                  </select>
                </label>
              ) : null}
              {isAdmin ? (
                <label className="mt-2 block">
                  Layer
                  <select
                    className="theme-switch mt-1 w-full"
                    value={chosen.layer}
                    onChange={(event) => {
                      void saveToken({ layer: event.target.value as TokenRecord["layer"] }).catch((err: unknown) =>
                        setError(err instanceof ApiError ? err.message : "Could not change the layer."),
                      );
                    }}
                  >
                    <option value="player">Visible to players</option>
                    <option value="gm">Hidden (GM only)</option>
                  </select>
                </label>
              ) : null}
              {sessionId ? (
                <TokenActions sessionId={sessionId} token={chosen} tokens={tokens} party={party} npcs={npcs} isGm={isAdmin} onError={setError} />
              ) : null}
            </div>
          ) : null}
          {sessionId && me && scene ? (
            <InitiativePanel sessionId={sessionId} isGm={isAdmin} meId={me.id} encounter={encounter} tokens={tokens} npcs={npcs} onError={setError} />
          ) : null}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-medium">Party</h2>
              {isAdmin || party.some((character) => character.isOwner) ? (
                <label className="flex items-center gap-1 whitespace-nowrap text-sm text-[var(--ink-dim)]">
                  HP amount
                  <input
                    type="number"
                    min={1}
                    max={999}
                    className="field-input w-14 text-center"
                    value={partyAmount}
                    onChange={(event) => setPartyAmount(event.target.value)}
                  />
                </label>
              ) : null}
            </div>
            {party.length === 0 ? <p className="text-sm text-[var(--ink-dim)]">No characters in this session yet.</p> : null}
            {party.map((character) => (
              <div key={character.id} className="mb-2 border-b border-[var(--hairline)] pb-2 text-sm">
                <div className="truncate font-medium">{character.name}</div>
                <div className="truncate text-[var(--ink-dim)]">
                  {character.hpCur}/{character.hpMax} HP{character.tempHp ? ` +${character.tempHp}` : ""} · AC {character.ac}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {isAdmin || character.isOwner ? (
                    <>
                      <button type="button" className="btn" aria-label={`Damage ${character.name}`} onClick={() => void partyHp(character, -1)}>
                        −
                      </button>
                      <button type="button" className="btn" aria-label={`Heal ${character.name}`} onClick={() => void partyHp(character, 1)}>
                        +
                      </button>
                    </>
                  ) : null}
                  <a className="btn" href={`/sheet/?id=${character.id}`} target="_blank" rel="noreferrer">
                    Sheet
                  </a>
                  {scene && (isAdmin || character.isOwner) ? (
                    <>
                      <button type="button" className="btn" onClick={() => void addToken(character)}>
                        Place
                      </button>
                      <label className={`btn cursor-pointer ${tokenUpload ? "pointer-events-none opacity-40" : ""}`}>
                        Image
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          disabled={tokenUpload}
                          aria-label={`Token image for ${character.name}`}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) setCharacterTokenImage(character, file);
                          }}
                        />
                      </label>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          {isAdmin && sessionId ? (
            <NpcPanel sessionId={sessionId} npcs={npcs} canPlace={!!scene} onPlace={(npc) => void placeNpc(npc)} onError={setError} />
          ) : null}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-medium">Handouts</h2>
              {isAdmin ? (
                <button type="button" className="btn" onClick={() => void addHandout()}>
                  Add
                </button>
              ) : null}
            </div>
            {handouts.length === 0 ? <p className="text-sm text-[var(--ink-dim)]">None shared.</p> : null}
            {handouts.map((handout) => (
              <article key={handout.id} className="mb-2 border-b border-[var(--hairline)] pb-2">
                <h3 className="font-medium">{handout.title}</h3>
                <div className="text-sm text-[var(--ink-dim)]" dangerouslySetInnerHTML={{ __html: handout.body }} />
              </article>
            ))}
          </div>
          </div>
          {sessionId ? (
            <TableLog
              sessionId={sessionId}
              isGm={isAdmin}
              renderTarget={(roll) => (
                <RollTarget
                  roll={roll}
                  tokens={tokens}
                  party={party}
                  npcs={npcs}
                  isGm={isAdmin}
                  meId={me?.id ?? null}
                  applied={appliedRolls.has(roll.id)}
                  onApply={(roll, target) => void applyDamage(roll, target)}
                />
              )}
            />
          ) : null}
        </aside>
        </div>
      </div>
    </div>
  );
}

function mapBounds(scene: SceneRecord | null): { w: number; h: number } {
  const map = scene?.mapUrl ? imageFor(scene.mapUrl) : null;
  if (map?.complete && map.naturalWidth > 0 && map.naturalHeight > 0) {
    return { w: map.naturalWidth, h: map.naturalHeight };
  }
  return { w: EMPTY_MAP_WIDTH, h: EMPTY_MAP_HEIGHT };
}

function positiveMod(value: number, step: number): number {
  if (!(step > 0)) return 0;
  const remainder = value % step;
  return remainder < 0 ? remainder + step : remainder;
}

function imageFor(url: string): HTMLImageElement {
  const cache = imageCache();
  const existing = cache.get(url);
  if (existing) return existing;
  const image = new Image();
  image.src = url;
  cache.set(url, image);
  return image;
}

const imageCache = (() => {
  const cache = new Map<string, HTMLImageElement>();
  return () => cache;
})();

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nearestDrawing(point: Point, items: DrawingRecord[], limit: number): DrawingRecord | null {
  let best: DrawingRecord | null = null;
  let bestDist = limit;
  for (const drawing of items) {
    for (let i = 1; i < drawing.points.length; i += 1) {
      const dist = pointSegmentDistance(point[0], point[1], drawing.points[i - 1][0], drawing.points[i - 1][1], drawing.points[i][0], drawing.points[i][1]);
      if (dist < bestDist) {
        bestDist = dist;
        best = drawing;
      }
    }
  }
  return best;
}

function nearestWall(point: Point, items: WallRecord[], limit: number): WallRecord | null {
  let best: WallRecord | null = null;
  let bestDist = limit;
  for (const wall of items) {
    const dist = pointSegmentDistance(point[0], point[1], wall.x1, wall.y1, wall.x2, wall.y2);
    if (dist < bestDist) {
      bestDist = dist;
      best = wall;
    }
  }
  return best;
}

function strokePoints(ctx: CanvasRenderingContext2D, points: Point[], color: string, width: number) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const point of points.slice(1)) ctx.lineTo(point[0], point[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function fillPoly(ctx: CanvasRenderingContext2D, points: Point[]) {
  if (points.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const point of points.slice(1)) ctx.lineTo(point[0], point[1]);
  ctx.closePath();
  ctx.fill();
}

function drawToken(
  ctx: CanvasRenderingContext2D,
  token: TokenRecord,
  grid: number,
  cache: Map<string, HTMLImageElement>,
  active: boolean,
  hasTurn: boolean,
  health: TokenHealth,
) {
  const radius = (token.size * grid) / 2;
  const unit = 1 / (ctx.getTransform().a || 1);
  if (hasTurn) {
    ctx.beginPath();
    ctx.arc(token.x, token.y, radius + 5 * unit, 0, Math.PI * 2);
    ctx.strokeStyle = "#d4a054";
    ctx.lineWidth = 3 * unit;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(token.x, token.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = token.color;
  ctx.fill();
  if (token.imageUrl) {
    const image = cache.get(token.imageUrl) || imageFor(token.imageUrl);
    if (image.complete && image.naturalWidth) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(token.x, token.y, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(image, token.x - radius, token.y - radius, radius * 2, radius * 2);
      ctx.restore();
    }
  }
  ctx.lineWidth = (active ? 3 : 1) / (ctx.getTransform().a || 1);
  ctx.strokeStyle = active ? "#f4f0e8" : "rgba(0,0,0,0.45)";
  ctx.stroke();
  ctx.fillStyle = "#1a120c";
  ctx.font = `${Math.max(12, radius / 2)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (!token.imageUrl) ctx.fillText(token.name.slice(0, 2), token.x, token.y);
  drawHealth(ctx, token, radius, unit, health);
}

// HP bar under the token and condition initials above it.
function drawHealth(ctx: CanvasRenderingContext2D, token: TokenRecord, radius: number, unit: number, health: TokenHealth) {
  let labelTop = token.y + radius + 2 * unit;
  if (health.fraction !== null) {
    const width = radius * 2;
    const height = Math.max(4 * unit, radius / 6);
    const left = token.x - radius;
    const top = token.y + radius + 2 * unit;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(left, top, width, height);
    ctx.fillStyle = health.fraction > 0.5 ? "#8faf72" : health.fraction > 0 ? "#d4654f" : "#555";
    ctx.fillRect(left, top, width * health.fraction, height);
    labelTop = top + height + 2 * unit;
  }
  if (health.label) {
    ctx.fillStyle = "#f4f0e8";
    ctx.font = `${Math.max(11 * unit, radius / 3.5)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(health.label, token.x, labelTop);
  }
  if (health.conditions.length) {
    ctx.fillStyle = "#f4f0e8";
    ctx.font = `${Math.max(10 * unit, radius / 3)}px sans-serif`;
    ctx.textBaseline = "bottom";
    const initials = health.conditions.slice(0, 3).map((name) => name.slice(0, 3)).join(" ");
    ctx.fillText(initials + (health.conditions.length > 3 ? " …" : ""), token.x, token.y - radius - 2 * unit);
  }
}

export default function TablePage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-[var(--ink-dim)]">Loading the table…</p>}>
      <TableInner />
    </Suspense>
  );
}
