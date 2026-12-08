import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, ViteDevServer, PreviewServer } from "vite";
import exifr from "exifr";
import {
  CULL_LOG_NAME,
  executeSort,
  undoLastSort,
  type DirLike,
  type FileHandleLike,
  type PlannedGroupAction,
} from "../src/modules/cull/sorter";
import { extractLargestJpeg } from "../src/modules/cull/rawPreview";
import { latLngToMeters, pointInPolygon, type Building3D, type Vec2 } from "../src/modules/sun/sun3dMath";

const osmCache = new Map<string, { ts: number; buildings: Building3D[]; source: string }>();
const geoCache = new Map<string, { ts: number; results: GeoResult[] }>();
const weatherCache = new Map<string, { ts: number; data: unknown }>();
const forecastGridCache = new Map<string, { ts: number; data: unknown }>();
let radarCache: { ts: number; data: unknown } | null = null;

export interface GeoResult {
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
}

function latLngToTile(lat: number, lng: number, zoom: number): [number, number] {
  const n = 1 << zoom;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return [x, y];
}

/** Primary source: OSMBuildings CDN GeoJSON tiles (fast ~300–500ms, precomputed heights, no Overpass rate limits). */
async function fetchFromOsmBuildingsCdn(lat: number, lng: number, radius: number): Promise<Building3D[]> {
  const z = 15;
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const corners: [number, number][] = [
    latLngToTile(lat - dLat, lng - dLng, z),
    latLngToTile(lat + dLat, lng + dLng, z),
    latLngToTile(lat - dLat, lng + dLng, z),
    latLngToTile(lat + dLat, lng - dLng, z),
  ];
  const uniqueTiles = new Map<string, [number, number]>();
  for (const [tx, ty] of corners) uniqueTiles.set(`${tx}/${ty}`, [tx, ty]);

  const tileResults = await Promise.all(
    [...uniqueTiles.values()].map(async ([tx, ty]) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const sub = ["a", "b", "c", "d"][(tx + ty) & 3];
        const res = await fetch(`https://${sub}.data.osmbuildings.org/0.2/59fcc2e8/tile/${z}/${tx}/${ty}.json`, {
          headers: { "User-Agent": "CineStage/1.0 (local photo-video planner)", Accept: "application/json" },
          signal: controller.signal,
        });
        if (res.status === 404 || res.status === 204) return [];
        if (!res.ok) throw new Error(`OSMBuildings HTTP ${res.status}`);
        const data = (await res.json()) as { features?: any[] };
        return data.features ?? [];
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  const seen = new Set<string>();
  const parsed: { b: Building3D; dist: number }[] = [];

  for (const features of tileResults) {
    for (const f of features) {
      const id = String(f.id ?? "");
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);

      const geom = f.geometry;
      if (!geom) continue;
      const rings: number[][][] =
        geom.type === "Polygon"
          ? [geom.coordinates?.[0]].filter(Boolean)
          : geom.type === "MultiPolygon"
            ? (geom.coordinates ?? []).map((p: any) => p?.[0]).filter(Boolean)
            : [];

      const props = f.properties ?? {};
      const hProp = parseFloat(props.height);
      const lvls = parseFloat(props.levels);
      const height = Number.isFinite(hProp) && hProp > 1 ? hProp : Number.isFinite(lvls) && lvls > 0 ? lvls * 3.5 : 10;

      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const ring = rings[rIdx];
        if (!Array.isArray(ring) || ring.length < 4) continue;
        const pts: Vec2[] = ring.slice(0, -1).map(([lon, la]) => latLngToMeters(la, lon, lat, lng));
        if (pts.length < 3) continue;
        const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        const dist = Math.hypot(cx, cy);
        if (dist > radius * 1.15) continue;
        if (pointInPolygon({ x: 0, y: 0 }, pts)) continue;
        parsed.push({ b: { id: `${id || "b"}-${rIdx}`, footprint: pts, height }, dist });
      }
    }
  }

  return parsed
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 85)
    .map((x) => x.b);
}

/** Backup source: OpenStreetMap official Core Map API (map.json?bbox=..., fast & reliable). */
async function fetchFromOsmCoreMap(lat: number, lng: number, radius: number): Promise<Building3D[]> {
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map((n) => n.toFixed(6)).join(",");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`, {
      headers: { "User-Agent": "CineStage/1.0 (local photo-video planner)", Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`OSM API HTTP ${res.status}`);
    const data = (await res.json()) as { elements?: any[] };
    const nodes = new Map<number, { lat: number; lon: number }>();
    for (const el of data.elements ?? []) {
      if (el.type === "node") nodes.set(el.id, { lat: el.lat, lon: el.lon });
    }
    const parsed: Building3D[] = [];
    for (const el of data.elements ?? []) {
      if (el.type !== "way" || !el.tags?.building || !Array.isArray(el.nodes) || el.nodes.length < 4) continue;
      const pts: Vec2[] = [];
      for (const nid of el.nodes.slice(0, -1)) {
        const nd = nodes.get(nid);
        if (nd) pts.push(latLngToMeters(nd.lat, nd.lon, lat, lng));
      }
      if (pts.length < 3 || pointInPolygon({ x: 0, y: 0 }, pts)) continue;
      const hTag = parseFloat(el.tags.height ?? "");
      const lvls = parseFloat(el.tags["building:levels"] ?? "");
      const height = Number.isFinite(hTag) && hTag > 1 ? hTag : Number.isFinite(lvls) && lvls > 0 ? lvls * 3.5 : 10;
      parsed.push({ id: `osm-${el.id}`, footprint: pts, height });
    }
    return parsed.slice(0, 85);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOsmBuildingsServer(
  lat: number,
  lng: number,
  radius = 120,
): Promise<{ buildings: Building3D[]; source: string }> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)},${radius}`;
  const cached = osmCache.get(key);
  if (cached && Date.now() - cached.ts < 10 * 60_000) {
    return { buildings: cached.buildings, source: cached.source };
  }

  const errs: string[] = [];
  // 1. Try OSMBuildings CDN first (fastest ~400ms, precomputed heights)
  try {
    const buildings = await fetchFromOsmBuildingsCdn(lat, lng, radius);
    if (buildings.length > 0) {
      osmCache.set(key, { ts: Date.now(), buildings, source: "osmbuildings-cdn" });
      return { buildings, source: "osmbuildings-cdn" };
    }
  } catch (e: any) {
    errs.push(e?.message ?? String(e));
  }

  // 2. Fallback to official OpenStreetMap Core API (map.json?bbox=...)
  try {
    const buildings = await fetchFromOsmCoreMap(lat, lng, radius);
    osmCache.set(key, { ts: Date.now(), buildings, source: "osm-core-api" });
    return { buildings, source: "osm-core-api" };
  } catch (e: any) {
    errs.push(e?.message ?? String(e));
  }

  throw new Error(`Building data unavailable (${errs.join("; ")})`);
}

/** Fast autocomplete geocoder: Photon (Komoot/OSM) primary + Nominatim fallback. */
async function fetchGeocodeServer(q: string): Promise<GeoResult[]> {
  const key = q.toLowerCase();
  const cached = geoCache.get(key);
  if (cached && Date.now() - cached.ts < 10 * 60_000) return cached.results;

  // 1. Photon autocomplete (built for fast typeahead on OpenStreetMap data)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`, {
      headers: { "User-Agent": "CineStage/1.0 (local photo-video planner)", Accept: "application/json" },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (r.ok) {
      const data = (await r.json()) as { features?: any[] };
      const results: GeoResult[] = (data.features ?? [])
        .map((f) => {
          const p = f.properties ?? {};
          const coords = f.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return null;
          const name = p.name || p.street || p.city || p.state || p.country || q;
          const subParts = [p.street, p.district, p.city, p.state, p.country].filter((x) => x && x !== name);
          return {
            name: String(name),
            subtitle: [...new Set(subParts)].slice(0, 3).join(", "),
            lat: Number(coords[1]),
            lng: Number(coords[0]),
          };
        })
        .filter((x): x is GeoResult => !!x && Number.isFinite(x.lat) && Number.isFinite(x.lng));
      if (results.length > 0) {
        geoCache.set(key, { ts: Date.now(), results });
        return results;
      }
    }
  } catch {
    // fall through to Nominatim
  }

  // 2. Nominatim fallback
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const r = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`,
    {
      headers: { "User-Agent": "CineStage/1.0 (local photo-video planner)", Accept: "application/json" },
      signal: controller.signal,
    },
  ).finally(() => clearTimeout(timer));
  if (!r.ok) throw new Error(`Geocoder HTTP ${r.status}`);
  const rows = (await r.json()) as Array<{ display_name: string; lat: string; lon: string }>;
  const results: GeoResult[] = rows.map((row) => {
    const parts = row.display_name.split(",").map((s) => s.trim());
    return {
      name: parts[0] || row.display_name,
      subtitle: parts.slice(1, 4).join(", "),
      lat: parseFloat(row.lat),
      lng: parseFloat(row.lon),
    };
  });
  geoCache.set(key, { ts: Date.now(), results });
  return results;
}

/** Ensure a filename is a safe single path segment (no traversal, no separators). */
export function assertSafeName(name: string): string {
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\") || path.basename(name) !== name) {
    throw new Error(`Invalid filename: ${name}`);
  }
  return name;
}

/** Validate that a directory exists and return its normalized absolute path. */
export async function resolveExistingDir(dir: string): Promise<string> {
  if (!dir || typeof dir !== "string") throw new Error("Missing folder path.");
  const abs = path.resolve(dir.trim().replace(/^"(.*)"$/, "$1"));
  const st = await fs.stat(abs);
  if (!st.isDirectory()) throw new Error(`Not a directory: ${abs}`);
  return abs;
}

/** Node.js filesystem implementation of CineStage's DirLike interface (reuses sorter.ts + xmp.ts verbatim). */
export class NodeDir implements DirLike {
  constructor(public readonly fullPath: string) {}

  async getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirLike> {
    const safe = assertSafeName(name);
    const sub = path.join(this.fullPath, safe);
    if (opts?.create) {
      await fs.mkdir(sub, { recursive: true });
    } else {
      const st = await fs.stat(sub);
      if (!st.isDirectory()) throw new Error(`Not a directory: ${safe}`);
    }
    return new NodeDir(sub);
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike> {
    const safe = assertSafeName(name);
    const filePath = path.join(this.fullPath, safe);
    if (!opts?.create) {
      const st = await fs.stat(filePath);
      if (!st.isFile()) throw new Error(`Not a file: ${safe}`);
    }

    return {
      name: safe,
      async getFile(): Promise<Blob> {
        const buf = await fs.readFile(filePath);
        return new Blob([buf]);
      },
      async createWritable() {
        const chunks: Buffer[] = [];
        return {
          async write(data: unknown) {
            if (typeof data === "string") {
              chunks.push(Buffer.from(data, "utf8"));
            } else if (data instanceof Blob) {
              chunks.push(Buffer.from(await data.arrayBuffer()));
            } else if (data instanceof Uint8Array) {
              chunks.push(Buffer.from(data));
            } else {
              chunks.push(Buffer.from(String(data), "utf8"));
            }
          },
          async close() {
            await fs.writeFile(filePath, Buffer.concat(chunks));
          },
        };
      },
      async move(destDir: DirLike, newName?: string) {
        if (!(destDir instanceof NodeDir)) {
          throw new Error("Incompatible destination directory");
        }
        const targetName = assertSafeName(newName ?? safe);
        const destPath = path.join(destDir.fullPath, targetName);
        await fs.rename(filePath, destPath);
      },
    };
  }

  async removeEntry(name: string): Promise<void> {
    const safe = assertSafeName(name);
    await fs.unlink(path.join(this.fullPath, safe));
  }
}

/** Open a native OS folder selection dialog on Windows (PowerShell STA dialog). */
function pickNativeFolder(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (process.platform === "win32") {
      const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.FolderBrowserDialog
$f.Description = "Select your shoot folder for CineStage Cull"
$f.ShowNewFolderButton = $false
$top = New-Object System.Windows.Forms.Form
$top.TopMost = $true
$res = $f.ShowDialog($top)
$top.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($f.SelectedPath) }
`;
      execFile(
        "powershell.exe",
        ["-NoProfile", "-STA", "-Command", psScript],
        { timeout: 120000 },
        (err, stdout) => {
          if (err) return reject(err);
          const picked = stdout.trim();
          resolve(picked || null);
        },
      );
      return;
    }
    if (process.platform === "darwin") {
      execFile(
        "osascript",
        ["-e", 'POSIX path of (choose folder with prompt "Select your shoot folder for CineStage")'],
        { timeout: 120000 },
        (err, stdout) => {
          if (err) return resolve(null);
          resolve(stdout.trim() || null);
        },
      );
      return;
    }
    resolve(null);
  });
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as T) : ({} as T);
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function mimeForExt(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".tif" || ext === ".tiff") return "image/tiff";
  if (ext === ".xmp" || ext === ".xml") return "application/xml";
  return "application/octet-stream";
}

function attachLocalFsMiddleware(middlewares: ViteDevServer["middlewares"] | PreviewServer["middlewares"]) {
  middlewares.use(async (rawReq, res, next) => {
    const req = rawReq as unknown as IncomingMessage;
    const rawUrl = req.url ?? "";
    if (!rawUrl.startsWith("/api/localfs/")) return next();

    const url = new URL(rawUrl, "http://localhost");
    const route = url.pathname.replace(/^\/api\/localfs\//, "");

    try {
      if (route === "health" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, platform: process.platform });
      }

      if (route === "pick" && req.method === "POST") {
        const picked = await pickNativeFolder();
        return sendJson(res, 200, picked ? { path: picked } : { cancelled: true });
      }

      if (route === "scan" && req.method === "POST") {
        const body = await readJsonBody<{ dir: string }>(req);
        const abs = await resolveExistingDir(body.dir);
        const entries = await fs.readdir(abs, { withFileTypes: true });
        const files: string[] = [];
        let hasUndoLog = false;
        for (const e of entries) {
          if (e.isFile()) {
            if (e.name === CULL_LOG_NAME) hasUndoLog = true;
            files.push(e.name);
          }
        }
        return sendJson(res, 200, {
          dir: abs,
          folderName: path.basename(abs) || abs,
          files,
          hasUndoLog,
        });
      }

      if (route === "file" && req.method === "GET") {
        const abs = await resolveExistingDir(url.searchParams.get("dir") ?? "");
        const safe = assertSafeName(url.searchParams.get("name") ?? "");
        const filePath = path.join(abs, safe);
        const buf = await fs.readFile(filePath);
        res.statusCode = 200;
        res.setHeader("Content-Type", mimeForExt(safe));
        res.setHeader("Content-Length", String(buf.byteLength));
        res.setHeader("Cache-Control", "private, max-age=60");
        res.end(buf);
        return;
      }

      // Fast embedded JPEG preview extraction on Node (reads first 6MB first to skip huge RAW sensor blocks)
      if (route === "preview" && req.method === "GET") {
        const abs = await resolveExistingDir(url.searchParams.get("dir") ?? "");
        const safe = assertSafeName(url.searchParams.get("name") ?? "");
        const filePath = path.join(abs, safe);
        const ext = path.extname(safe).toLowerCase();
        if (ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp") {
          const buf = await fs.readFile(filePath);
          res.statusCode = 200;
          res.setHeader("Content-Type", mimeForExt(safe));
          res.setHeader("Cache-Control", "private, max-age=120");
          res.end(buf);
          return;
        }

        // Fast path: check first 6 MB (Canon CR2/CR3 & most RAWs place their full JPEG preview near the start)
        let jpeg: Uint8Array | null = null;
        const st = await fs.stat(filePath);
        if (st.size > 6 * 1024 * 1024) {
          const fh = await fs.open(filePath, "r");
          try {
            const headBuf = new Uint8Array(6 * 1024 * 1024);
            const { bytesRead } = await fh.read(headBuf, 0, headBuf.byteLength, 0);
            const candidate = extractLargestJpeg(headBuf.subarray(0, bytesRead));
            if (candidate && candidate.byteLength >= 40_000) {
              jpeg = candidate;
            }
          } finally {
            await fh.close();
          }
        }
        // Full scan fallback if preview lives later in the file (e.g. some NEF/ARW/RAF layouts)
        if (!jpeg) {
          const buf = await fs.readFile(filePath);
          jpeg = extractLargestJpeg(buf);
        }
        if (!jpeg) {
          return sendJson(res, 404, { error: "No browser-decodable JPEG preview found in RAW file." });
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Content-Length", String(jpeg.byteLength));
        res.setHeader("Cache-Control", "private, max-age=120");
        res.end(Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength));
        return;
      }

      // Fast header-only EXIF extraction directly from the RAW/JPEG file on disk
      if (route === "exif" && req.method === "GET") {
        const abs = await resolveExistingDir(url.searchParams.get("dir") ?? "");
        const safe = assertSafeName(url.searchParams.get("name") ?? "");
        const filePath = path.join(abs, safe);
        try {
          const ex = await exifr.parse(filePath, {
            pick: ["ExposureTime", "FNumber", "ISO", "FocalLength", "LensModel", "DateTimeOriginal"],
          });
          return sendJson(res, 200, {
            ExposureTime: ex?.ExposureTime,
            FNumber: ex?.FNumber,
            ISO: ex?.ISO,
            FocalLength: ex?.FocalLength,
            LensModel: ex?.LensModel,
            DateTimeOriginal: ex?.DateTimeOriginal instanceof Date ? ex.DateTimeOriginal.getTime() : undefined,
          });
        } catch {
          return sendJson(res, 200, {});
        }
      }

      if (route === "sort" && req.method === "POST") {
        const body = await readJsonBody<{ dir: string; actions: PlannedGroupAction[] }>(req);
        const abs = await resolveExistingDir(body.dir);
        const report = await executeSort(new NodeDir(abs), body.actions ?? []);
        return sendJson(res, 200, report);
      }

      if (route === "undo" && req.method === "POST") {
        const body = await readJsonBody<{ dir: string }>(req);
        const abs = await resolveExistingDir(body.dir);
        const result = await undoLastSort(new NodeDir(abs));
        return sendJson(res, 200, result);
      }

      if (route === "buildings" && req.method === "GET") {
        const lat = parseFloat(url.searchParams.get("lat") ?? "");
        const lng = parseFloat(url.searchParams.get("lng") ?? "");
        const radius = Math.max(40, Math.min(250, parseInt(url.searchParams.get("radius") ?? "120", 10) || 120));
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          return sendJson(res, 400, { error: "Invalid lat/lng" });
        }
        const result = await fetchOsmBuildingsServer(lat, lng, radius);
        return sendJson(res, 200, result);
      }

      if (route === "geocode" && req.method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim();
        if (!q) return sendJson(res, 200, { results: [] });
        const results = await fetchGeocodeServer(q);
        return sendJson(res, 200, { results });
      }

      // Open-Meteo (NOAA GFS / ECMWF global model) hourly + 7-day weather forecast
      if (route === "weather" && req.method === "GET") {
        const lat = parseFloat(url.searchParams.get("lat") ?? "");
        const lng = parseFloat(url.searchParams.get("lng") ?? "");
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          return sendJson(res, 400, { error: "Invalid lat/lng" });
        }
        const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
        const cached = weatherCache.get(key);
        if (cached && Date.now() - cached.ts < 5 * 60_000) {
          return sendJson(res, 200, cached.data);
        }
        const omUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
          `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,surface_pressure` +
          `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,surface_pressure` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max` +
          `&timezone=auto&forecast_days=7`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const r = await fetch(omUrl, {
          headers: { "User-Agent": "CineStage/1.0", Accept: "application/json" },
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));
        if (!r.ok) return sendJson(res, 502, { error: `Weather API HTTP ${r.status}` });
        const data = await r.json();
        weatherCache.set(key, { ts: Date.now(), data });
        return sendJson(res, 200, data);
      }

      // Live Global Precipitation Radar: NOAA/SSEC RealEarth (Global Rain Rate + Global Storm IR) + RainViewer Doppler
      if (route === "radar" && req.method === "GET") {
        if (radarCache && Date.now() - radarCache.ts < 3 * 60_000) {
          return sendJson(res, 200, radarCache.data);
        }
        const fetchJsonSoft = async (target: string, ms = 10000) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), ms);
          try {
            const r = await fetch(target, {
              headers: { "User-Agent": "CineStage/1.0", Accept: "application/json" },
              signal: controller.signal,
            });
            return r.ok ? await r.json() : null;
          } catch {
            return null;
          } finally {
            clearTimeout(timer);
          }
        };

        const [realearth, rainviewer] = await Promise.all([
          fetchJsonSoft("https://realearth.ssec.wisc.edu/api/times?products=NOAA-ERR,globalir-avn"),
          fetchJsonSoft("https://api.rainviewer.com/public/weather-maps.json"),
        ]);

        if (!realearth && !rainviewer) {
          return sendJson(res, 502, { error: "All radar feeds unreachable" });
        }

        const payload = {
          realearth: realearth ?? {},
          rainviewer: rainviewer ?? null,
          // Keep top-level rainviewer fields for backwards compatibility
          host: rainviewer?.host ?? "https://tilecache.rainviewer.com",
          radar: rainviewer?.radar ?? { past: [], nowcast: [] },
        };
        radarCache = { ts: Date.now(), data: payload };
        return sendJson(res, 200, payload);
      }

      // 72-hour Future Forecast Radar Grid (Open-Meteo NOAA GFS / ECMWF 9x7 spatial mesh)
      if (route === "forecast-grid" && req.method === "GET") {
        const lat = parseFloat(url.searchParams.get("lat") ?? "");
        const lng = parseFloat(url.searchParams.get("lng") ?? "");
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          return sendJson(res, 400, { error: "Invalid lat/lng" });
        }
        const cLat = Math.round(lat * 4) / 4;
        const cLng = Math.round(lng * 4) / 4;
        const key = `${cLat.toFixed(2)},${cLng.toFixed(2)}`;
        const cached = forecastGridCache.get(key);
        if (cached && Date.now() - cached.ts < 15 * 60_000) {
          return sendJson(res, 200, cached.data);
        }

        const rows = 7;
        const cols = 9;
        const dLat = 3.0;
        const dLng = 4.0;
        const north = Math.min(82, cLat + dLat);
        const south = Math.max(-82, cLat - dLat);
        const west = cLng - dLng;
        const east = cLng + dLng;

        const lats: string[] = [];
        const lngs: string[] = [];
        for (let r = 0; r < rows; r++) {
          const la = north - (r / (rows - 1)) * (north - south);
          for (let c = 0; c < cols; c++) {
            const ln = west + (c / (cols - 1)) * (east - west);
            lats.push(la.toFixed(3));
            lngs.push(ln.toFixed(3));
          }
        }

        const omUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${lats.join(",")}&longitude=${lngs.join(",")}` +
          `&hourly=precipitation,precipitation_probability,cloud_cover,wind_speed_10m,wind_direction_10m` +
          `&forecast_days=3&timezone=auto`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        const r = await fetch(omUrl, {
          headers: { "User-Agent": "CineStage/1.0", Accept: "application/json" },
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));
        if (!r.ok) return sendJson(res, 502, { error: `Forecast grid HTTP ${r.status}` });
        const raw = await r.json();
        const arr = Array.isArray(raw) ? raw : [raw];
        const times: string[] = arr[0]?.hourly?.time ?? [];
        const nHours = times.length;
        const nPts = rows * cols;
        const precipMm: number[][] = [];
        const precipProb: number[][] = [];
        const cloud: number[][] = [];
        const windKmh: number[][] = [];
        const windDir: number[][] = [];

        for (let hi = 0; hi < nHours; hi++) {
          const pArr = new Array<number>(nPts);
          const prArr = new Array<number>(nPts);
          const cArr = new Array<number>(nPts);
          const wsArr = new Array<number>(nPts);
          const wdArr = new Array<number>(nPts);
          for (let pi = 0; pi < nPts; pi++) {
            const h = arr[pi]?.hourly;
            pArr[pi] = Number(h?.precipitation?.[hi] ?? 0);
            prArr[pi] = Number(h?.precipitation_probability?.[hi] ?? 0);
            cArr[pi] = Number(h?.cloud_cover?.[hi] ?? 0);
            wsArr[pi] = Number(h?.wind_speed_10m?.[hi] ?? 0);
            wdArr[pi] = Number(h?.wind_direction_10m?.[hi] ?? 0);
          }
          precipMm.push(pArr);
          precipProb.push(prArr);
          cloud.push(cArr);
          windKmh.push(wsArr);
          windDir.push(wdArr);
        }

        const gridPayload = {
          bounds: [
            [south, west],
            [north, east],
          ],
          rows,
          cols,
          times,
          precipMm,
          precipProb,
          cloud,
          windKmh,
          windDir,
        };
        forecastGridCache.set(key, { ts: Date.now(), data: gridPayload });
        return sendJson(res, 200, gridPayload);
      }

      sendJson(res, 404, { error: `Unknown endpoint: ${route}` });
    } catch (e: any) {
      sendJson(res, 400, { error: e?.message ?? String(e) });
    }
  });
}

export function localFsPlugin(): Plugin {
  return {
    name: "cinestage-local-fs",
    configureServer(server) {
      attachLocalFsMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachLocalFsMiddleware(server.middlewares);
    },
  };
}
