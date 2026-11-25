import type { WallRecord } from "@/lib/table-types";

export type Point = [number, number];

function hitDistance(ox: number, oy: number, dx: number, dy: number, wall: WallRecord): number | null {
  if (wall.door && wall.open) return null;
  const sx = wall.x2 - wall.x1;
  const sy = wall.y2 - wall.y1;
  const den = dx * sy - dy * sx;
  if (Math.abs(den) < 1e-8) return null;
  const t = ((wall.x1 - ox) * sy - (wall.y1 - oy) * sx) / den;
  const u = ((wall.x1 - ox) * dy - (wall.y1 - oy) * dx) / den;
  if (t > 0.5 && u >= 0 && u <= 1) return t;
  return null;
}

/** Visibility polygon from a point, clipped by closed walls and doors. */
export function visibilityPolygon(originX: number, originY: number, radius: number, walls: WallRecord[]): Point[] {
  const steps = 96;
  const points: Point[] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let dist = radius;
    for (const wall of walls) {
      const hit = hitDistance(originX, originY, dx, dy, wall);
      if (hit != null && hit < dist) dist = hit;
    }
    points.push([originX + dx * dist, originY + dy * dist]);
  }
  return points;
}
