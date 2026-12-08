/**
 * Pure 3D coordinate & solar shadow math for Sun3DView.
 * World coordinate system (meters):
 *   +X = East, +Y = North, +Z = Up
 * Compass azimuth: 0° = North (+Y), 90° = East (+X), 180° = South (-Y), 270° = West (-X).
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Building3D {
  id: string;
  footprint: Vec2[]; // CCW or CW polygon in meters (East=x, North=y)
  height: number; // meters
  color?: string;
  kind?: "building" | "wall" | "subject";
}

const RAD = Math.PI / 180;

/** Unit direction vector pointing FROM origin TOWARD the sun. */
export function sunVector(altitudeDeg: number, azimuthDeg: number): Vec3 {
  const alt = altitudeDeg * RAD;
  const az = azimuthDeg * RAD;
  const cosAlt = Math.cos(alt);
  return {
    x: cosAlt * Math.sin(az), // East
    y: cosAlt * Math.cos(az), // North
    z: Math.sin(alt), // Up
  };
}

/** Rotate a 2D point clockwise by degrees (compass convention). */
export function rotate2D(p: Vec2, deg: number): Vec2 {
  const r = deg * RAD;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: p.x * c + p.y * s, y: -p.x * s + p.y * c };
}

/**
 * Project a roof vertex (x, y, height) along the sun ray onto the ground plane (z = 0).
 * Clamps extreme low-angle shadow length so sunrise/sunset shadows stay well-behaved visually.
 */
export function projectShadowPoint(p: Vec2, height: number, altitudeDeg: number, azimuthDeg: number, maxLen = 140): Vec2 | null {
  if (altitudeDeg <= 0.3) return null;
  const sv = sunVector(altitudeDeg, azimuthDeg);
  const rawLen = height / Math.tan(altitudeDeg * RAD);
  const len = Math.min(rawLen, maxLen);
  const horiz = Math.hypot(sv.x, sv.y) || 1;
  // Shadow falls OPPOSITE the sun direction
  return {
    x: p.x - (sv.x / horiz) * len,
    y: p.y - (sv.y / horiz) * len,
  };
}

/** 2D Monotone Chain convex hull (used to combine building base + projected roof shadow into one clean cast shadow polygon). */
export function convexHull2D(points: Vec2[]): Vec2[] {
  if (points.length <= 3) return points;
  const pts = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** Compute the ground shadow polygon of an extruded building footprint. */
export function buildingShadowPolygon(footprint: Vec2[], height: number, altitudeDeg: number, azimuthDeg: number): Vec2[] | null {
  if (altitudeDeg <= 0.3 || footprint.length < 3) return null;
  const all: Vec2[] = [...footprint];
  for (const pt of footprint) {
    const sh = projectShadowPoint(pt, height, altitudeDeg, azimuthDeg);
    if (sh) all.push(sh);
  }
  return convexHull2D(all);
}

/** Point-in-polygon check (ray casting) to test whether the center subject is in building shade. */
export function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export type ScenePresetId = "intersection" | "canyon" | "courtyard" | "studio";

function rect(cx: number, cy: number, w: number, d: number): Vec2[] {
  const hw = w / 2,
    hd = d / 2;
  return [
    { x: cx - hw, y: cy - hd },
    { x: cx + hw, y: cy - hd },
    { x: cx + hw, y: cy + hd },
    { x: cx - hw, y: cy + hd },
  ];
}

export function getPresetBuildings(preset: ScenePresetId): Building3D[] {
  switch (preset) {
    case "canyon":
      return [
        { id: "w1", footprint: rect(-18, -14, 14, 18), height: 22 },
        { id: "w2", footprint: rect(-18, 12, 14, 22), height: 28 },
        { id: "e1", footprint: rect(18, -12, 14, 20), height: 18 },
        { id: "e2", footprint: rect(18, 14, 14, 18), height: 25 },
      ];
    case "courtyard":
      return [
        { id: "n1", footprint: rect(0, 18, 32, 10), height: 14 },
        { id: "w1", footprint: rect(-16, 0, 10, 26), height: 11 },
        { id: "wall", footprint: rect(15, -4, 3, 18), height: 4.5, kind: "wall" },
      ];
    case "studio":
      return [
        { id: "tower", footprint: rect(-16, 10, 12, 12), height: 24 },
        { id: "wall", footprint: rect(12, 8, 2.5, 14), height: 6, kind: "wall" },
      ];
    case "intersection":
    default:
      return [
        { id: "nw", footprint: rect(-20, 20, 16, 16), height: 26 },
        { id: "ne", footprint: rect(20, 20, 15, 15), height: 18 },
        { id: "sw", footprint: rect(-21, -20, 16, 14), height: 14 },
        { id: "se", footprint: rect(21, -19, 15, 16), height: 21 },
      ];
  }
}

/** Convert lat/lng to local meters relative to (refLat, refLng). */
export function latLngToMeters(lat: number, lng: number, refLat: number, refLng: number): Vec2 {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos(refLat * RAD);
  return {
    x: (lng - refLng) * mPerDegLng,
    y: (lat - refLat) * mPerDegLat,
  };
}
