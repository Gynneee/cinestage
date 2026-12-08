import getStroke from "perfect-freehand";
import type { Stroke } from "../../types";

export const ASPECT_RATIOS: { id: string; label: string; ratio: number }[] = [
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "2.39:1", label: "2.39:1 Scope", ratio: 2.39 },
  { id: "1.85:1", label: "1.85:1 Flat", ratio: 1.85 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "4:5", label: "4:5 Portrait", ratio: 4 / 5 },
  { id: "1:1", label: "1:1 Square", ratio: 1 },
  { id: "9:16", label: "9:16 Vertical", ratio: 9 / 16 },
];

export function normalizePoint(x: number, y: number, width: number, height: number, pressure = 0.5): [number, number, number] {
  return [
    Math.max(0, Math.min(1, x / (width || 1))),
    Math.max(0, Math.min(1, y / (height || 1))),
    Math.max(0.1, Math.min(1, pressure || 0.5)),
  ];
}

export function getSvgPathFromStroke(points: number[][]): string {
  if (!points.length) return "";
  const d: (string | number)[] = [];
  const [first, ...rest] = points;
  d.push("M", first[0].toFixed(1), first[1].toFixed(1), "Q");
  for (let i = 0; i < rest.length; i++) {
    const p0 = i === 0 ? first : rest[i - 1];
    const p1 = rest[i];
    d.push(p0[0].toFixed(1), p0[1].toFixed(1), ((p0[0] + p1[0]) / 2).toFixed(1), ((p0[1] + p1[1]) / 2).toFixed(1));
  }
  d.push("Z");
  return d.join(" ");
}

export function strokeToSvgPath(stroke: Stroke, width: number, height: number): string {
  if (stroke.points.length === 0) return "";
  const scaled = stroke.points.map(([x, y, p]) => [x * width, y * height, p]);
  const baseSize = (stroke.size / 1000) * width;
  const outline = getStroke(scaled, {
    size: stroke.tool === "marker" ? baseSize * 2.4 : baseSize,
    thinning: stroke.tool === "marker" ? 0.1 : 0.5,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: false,
  });
  return getSvgPathFromStroke(outline);
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by) in normalized 0..1 space. */
export function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function strokeHitTest(stroke: Stroke, nx: number, ny: number, radius = 0.025): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) return Math.hypot(nx - pts[0][0], ny - pts[0][1]) <= radius;
  if (stroke.tool === "arrow") {
    const a = pts[0];
    const b = pts[pts.length - 1];
    return pointToSegmentDist(nx, ny, a[0], a[1], b[0], b[1]) <= radius;
  }
  for (let i = 1; i < pts.length; i++) {
    if (pointToSegmentDist(nx, ny, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= radius) {
      return true;
    }
  }
  return false;
}

export function reorderList<T extends { id: string }>(items: T[], fromId: string, toId: string): T[] {
  if (fromId === toId) return items;
  const copy = [...items];
  const fromIdx = copy.findIndex((i) => i.id === fromId);
  const toIdx = copy.findIndex((i) => i.id === toId);
  if (fromIdx < 0 || toIdx < 0) return items;
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}
