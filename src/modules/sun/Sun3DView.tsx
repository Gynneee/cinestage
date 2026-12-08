import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Compass, Eye, Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "../../store/ui";
import { checkLocalBridge } from "../cull/localFsClient";
import { phaseForAltitude, sunPosition } from "./sun";
import {
  buildingShadowPolygon,
  getPresetBuildings,
  latLngToMeters,
  pointInPolygon,
  projectShadowPoint,
  rotate2D,
  sunVector,
  type Building3D,
  type ScenePresetId,
  type Vec2,
  type Vec3,
} from "./sun3dMath";

const PRESETS: { id: ScenePresetId; label: string }[] = [
  { id: "intersection", label: "City Block" },
  { id: "canyon", label: "Street Canyon" },
  { id: "courtyard", label: "Courtyard" },
  { id: "studio", label: "Tower + Wall" },
];

export function Sun3DView({
  lat,
  lng,
  dateStr,
  minutes,
  subjectHeight,
  onChangeMinutes,
}: {
  lat: number;
  lng: number;
  dateStr: string;
  minutes: number;
  subjectHeight: number;
  onChangeMinutes: (m: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [preset, setPreset] = useState<ScenePresetId>("intersection");
  const [osmBuildings, setOsmBuildings] = useState<Building3D[] | null>(null);
  const [loadingOsm, setLoadingOsm] = useState(false);
  const [heightScale, setHeightScale] = useState(1);
  const [sceneRot, setSceneRot] = useState(0); // rotate synthetic presets to align street angle
  const [playing, setPlaying] = useState(false);

  // Orbit camera angles (yaw in deg around Z, pitch in deg above ground, zoom distance)
  const [cam, setCam] = useState({ yaw: 38, pitch: 34, dist: 105 });
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  // Clear OSM buildings when moving far from where they were fetched
  useEffect(() => {
    setOsmBuildings(null);
  }, [lat, lng]);

  // Timelapse animation loop
  const minRef = useRef(minutes);
  minRef.current = minutes;
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      onChangeMinutes((minRef.current + 4) % 1440);
    }, 40);
    return () => window.clearInterval(id);
  }, [playing, onChangeMinutes]);

  const buildings = useMemo<Building3D[]>(() => {
    if (osmBuildings) {
      return osmBuildings.map((b) => ({ ...b, height: b.height * heightScale }));
    }
    return getPresetBuildings(preset).map((b) => ({
      ...b,
      height: b.height * heightScale,
      footprint: b.footprint.map((p) => rotate2D(p, sceneRot)),
    }));
  }, [osmBuildings, preset, heightScale, sceneRot]);

  // Precompute 3D sky arcs (today + solstices) for the chosen date & location
  const skyArcs = useMemo(() => {
    const R = 48;
    const sampleArc = (dStr: string, stepMin: number) => {
      const base = new Date(`${dStr}T00:00:00`);
      const pts: { v: Vec3; hour?: number }[] = [];
      for (let m = 0; m <= 1440; m += stepMin) {
        const p = sunPosition(new Date(base.getTime() + m * 60000), lat, lng);
        if (p.altitude >= -1) {
          const sv = sunVector(Math.max(0, p.altitude), p.azimuth);
          pts.push({
            v: { x: sv.x * R, y: sv.y * R, z: sv.z * R },
            hour: m % 120 === 0 ? Math.floor(m / 60) : undefined,
          });
        }
      }
      return pts;
    };
    const yr = new Date(`${dateStr}T00:00:00`).getFullYear() || new Date().getFullYear();
    return {
      today: sampleArc(dateStr, 10),
      june: sampleArc(`${yr}-06-21`, 20),
      dec: sampleArc(`${yr}-12-21`, 20),
    };
  }, [dateStr, lat, lng]);

  const curDate = useMemo(() => {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setMinutes(minutes);
    return d;
  }, [dateStr, minutes]);

  const sun = useMemo(() => sunPosition(curDate, lat, lng), [curDate, lat, lng]);

  // Determine whether center subject (0,0) is currently in building shade
  const inShade = useMemo(() => {
    if (sun.altitude <= 0.3) return true;
    for (const b of buildings) {
      const poly = buildingShadowPolygon(b.footprint, b.height, sun.altitude, sun.azimuth);
      if (poly && pointInPolygon({ x: 0, y: 0 }, poly)) return true;
    }
    return false;
  }, [buildings, sun.altitude, sun.azimuth]);

  // Fetch real nearby OpenStreetMap building footprints via CineStage local server proxy (avoids CORS/UA blocks + retries multiple mirrors)
  const fetchNearbyBuildings = async () => {
    setLoadingOsm(true);
    try {
      let parsed: Building3D[] = [];
      let proxyOk = false;

      // 1. Prefer CineStage local Vite proxy when active
      if (await checkLocalBridge()) {
        try {
          const proxyRes = await fetch(
            `/api/localfs/buildings?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}&radius=120`,
          );
          if (proxyRes.ok && (proxyRes.headers.get("content-type") ?? "").includes("application/json")) {
            const proxyJson = await proxyRes.json();
            if (Array.isArray(proxyJson.buildings)) {
              parsed = proxyJson.buildings;
              proxyOk = true;
            }
          }
        } catch {
          // fall through to direct browser fetch
        }
      }

      // 2. Direct browser fetch for static deployments (OSMBuildings CDN primary + OSM Core API 0.6 backup)
      if (!proxyOk) {
        const z = 15;
        const toTile = (la: number, ln: number): [number, number] => {
          const n = 1 << z;
          const x = Math.floor(((ln + 180) / 360) * n);
          const r = (la * Math.PI) / 180;
          const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
          return [x, y];
        };
        const dLa = 120 / 111320;
        const dLn = 120 / (111320 * Math.cos((lat * Math.PI) / 180));
        const seenTiles = new Set<string>();
        const tiles: [number, number][] = [];
        for (const [tx, ty] of [
          toTile(lat - dLa, lng - dLn),
          toTile(lat + dLa, lng - dLn),
          toTile(lat - dLa, lng + dLn),
          toTile(lat + dLa, lng + dLn),
        ]) {
          const k = `${tx},${ty}`;
          if (!seenTiles.has(k)) {
            seenTiles.add(k);
            tiles.push([tx, ty]);
          }
        }

        const seenIds = new Set<string>();
        await Promise.all(
          tiles.map(async ([tx, ty], i) => {
            try {
              const sub = ["a", "b", "c", "d"][i % 4];
              const res = await fetch(`https://${sub}.data.osmbuildings.org/0.2/59fcc2e8/tile/${z}/${tx}/${ty}.json`);
              if (!res.ok) return;
              const data = await res.json();
              for (const f of data.features ?? []) {
                const id = String(f.id ?? "");
                if (id && seenIds.has(id)) continue;
                const ring =
                  f.geometry?.type === "Polygon"
                    ? f.geometry.coordinates?.[0]
                    : f.geometry?.type === "MultiPolygon"
                      ? f.geometry.coordinates?.[0]?.[0]
                      : null;
                if (!Array.isArray(ring) || ring.length < 4) continue;
                const pts: Vec2[] = ring.slice(0, -1).map(([lon, la]: [number, number]) => latLngToMeters(la, lon, lat, lng));
                if (pts.length < 3 || pointInPolygon({ x: 0, y: 0 }, pts)) continue;
                const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
                const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
                if (Math.hypot(cx, cy) > 135) continue;
                const hProp = parseFloat(f.properties?.height);
                const lvls = parseFloat(f.properties?.levels);
                const height =
                  Number.isFinite(hProp) && hProp > 1 ? hProp : Number.isFinite(lvls) && lvls > 0 ? lvls * 3.5 : 10;
                if (id) seenIds.add(id);
                parsed.push({ id: id || String(parsed.length), footprint: pts, height });
              }
            } catch {
              // ignore tile error
            }
          }),
        );

        // Backup: official OSM Core API 0.6 bbox JSON (CORS-enabled worldwide)
        if (parsed.length === 0) {
          const bbox = `${(lng - dLn).toFixed(6)},${(lat - dLa).toFixed(6)},${(lng + dLn).toFixed(6)},${(lat + dLa).toFixed(6)}`;
          const res2 = await fetch(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`);
          if (!res2.ok) throw new Error(`OSM HTTP ${res2.status}`);
          const osm = await res2.json();
          const nodes = new Map<number, [number, number]>();
          for (const el of osm.elements ?? []) {
            if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
              nodes.set(el.id, [el.lat, el.lon]);
            }
          }
          for (const el of osm.elements ?? []) {
            if (el.type !== "way" || !el.tags?.building || !Array.isArray(el.nodes) || el.nodes.length < 4) continue;
            const coords = el.nodes
              .slice(0, -1)
              .map((nid: number) => nodes.get(nid))
              .filter(Boolean) as [number, number][];
            if (coords.length < 3) continue;
            const pts = coords.map(([la, ln]) => latLngToMeters(la, ln, lat, lng));
            if (pointInPolygon({ x: 0, y: 0 }, pts)) continue;
            const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
            const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
            if (Math.hypot(cx, cy) > 135) continue;
            const hTag = parseFloat(String(el.tags.height ?? "").replace(/[^\d.]/g, ""));
            const lTag = parseFloat(String(el.tags["building:levels"] ?? ""));
            const height = Number.isFinite(hTag) && hTag > 1 ? hTag : Number.isFinite(lTag) && lTag > 0 ? lTag * 3.5 : 10;
            parsed.push({ id: String(el.id), footprint: pts, height });
          }
        }
      }

      if (!parsed.length) {
        toast("No mapped OSM building footprints within 120m of this pin — try moving the map pin over a city block.", "info");
      } else {
        setOsmBuildings(parsed.slice(0, 80));
        toast(`Loaded ${Math.min(80, parsed.length)} real OSM buildings around pin`, "good");
      }
    } catch (e: any) {
      toast(`Could not load OSM buildings: ${e?.message ?? "Overpass servers busy, try again in a moment."}`, "bad");
    } finally {
      setLoadingOsm(false);
    }
  };

  // Draw the 3D scene onto canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.max(300, wrap.clientWidth);
      const H = 370;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const phase = phaseForAltitude(sun.altitude);
      const sv = sunVector(sun.altitude, sun.azimuth);

      // Sky gradient based on sun phase
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      if (phase === "night" || phase === "astro") {
        sky.addColorStop(0, "#0b1020");
        sky.addColorStop(1, "#182038");
      } else if (phase === "blue" || phase === "nautical") {
        sky.addColorStop(0, "#17264d");
        sky.addColorStop(1, "#3b4c80");
      } else if (phase === "golden") {
        sky.addColorStop(0, "#233252");
        sky.addColorStop(0.55, "#6b4749");
        sky.addColorStop(1, "#c77a52");
      } else {
        sky.addColorStop(0, "#1d3557");
        sky.addColorStop(0.65, "#3a5f85");
        sky.addColorStop(1, "#5c7f9e");
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Camera basis (orbit around target (0, 0, 4))
      const yaw = (cam.yaw * Math.PI) / 180;
      const pitch = (cam.pitch * Math.PI) / 180;
      const target: Vec3 = { x: 0, y: 0, z: 4 };
      const eye: Vec3 = {
        x: target.x + cam.dist * Math.cos(pitch) * Math.sin(yaw),
        y: target.y - cam.dist * Math.cos(pitch) * Math.cos(yaw),
        z: target.z + cam.dist * Math.sin(pitch),
      };

      const fwdLen = Math.hypot(target.x - eye.x, target.y - eye.y, target.z - eye.z) || 1;
      const fwd: Vec3 = {
        x: (target.x - eye.x) / fwdLen,
        y: (target.y - eye.y) / fwdLen,
        z: (target.z - eye.z) / fwdLen,
      };
      // right = normalize(fwd x up(0,0,1)) = (fwd.y, -fwd.x, 0)
      const rLen = Math.hypot(fwd.y, -fwd.x) || 1;
      const right: Vec3 = { x: fwd.y / rLen, y: -fwd.x / rLen, z: 0 };
      // up = right x fwd
      const up: Vec3 = {
        x: right.y * fwd.z - right.z * fwd.y,
        y: right.z * fwd.x - right.x * fwd.z,
        z: right.x * fwd.y - right.y * fwd.x,
      };

      const fovScale = Math.min(W, H) * 1.15;
      const project = (p: Vec3): { sx: number; sy: number; depth: number } | null => {
        const dx = p.x - eye.x;
        const dy = p.y - eye.y;
        const dz = p.z - eye.z;
        const cz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
        if (cz < 1) return null;
        const cx = dx * right.x + dy * right.y + dz * right.z;
        const cy = dx * up.x + dy * up.y + dz * up.z;
        return {
          sx: W / 2 + (cx / cz) * fovScale,
          sy: H * 0.56 - (cy / cz) * fovScale,
          depth: cz,
        };
      };

      const drawPoly3D = (pts: Vec3[], fill?: string, stroke?: string, lineWidth = 1) => {
        const proj = pts.map(project);
        if (proj.some((p) => !p)) return;
        ctx.beginPath();
        proj.forEach((p, i) => (i === 0 ? ctx.moveTo(p!.sx, p!.sy) : ctx.lineTo(p!.sx, p!.sy)));
        ctx.closePath();
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        }
      };

      // 1. Ground compass disc (radius 52m)
      const discPts: Vec3[] = [];
      for (let a = 0; a < 360; a += 6) {
        const r = (a * Math.PI) / 180;
        discPts.push({ x: Math.sin(r) * 52, y: Math.cos(r) * 52, z: 0 });
      }
      drawPoly3D(
        discPts,
        phase === "night" ? "#151926" : phase === "golden" ? "#2e2d34" : "#262b35",
        "rgba(255,255,255,0.22)",
        1.5,
      );

      // Metric 10m ground grid clipped inside circle
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      for (let g = -40; g <= 40; g += 10) {
        const span = Math.sqrt(Math.max(0, 50 * 50 - g * g));
        const a = project({ x: g, y: -span, z: 0 });
        const b = project({ x: g, y: span, z: 0 });
        if (a && b) {
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
        const c = project({ x: -span, y: g, z: 0 });
        const d = project({ x: span, y: g, z: 0 });
        if (c && d) {
          ctx.beginPath();
          ctx.moveTo(c.sx, c.sy);
          ctx.lineTo(d.sx, d.sy);
          ctx.stroke();
        }
      }

      // Cardinal N/E/S/W labels around compass ring
      const cardinals: [string, number, number, string][] = [
        ["N", 0, 56, "#f2ab84"],
        ["E", 56, 0, "#e6e3de"],
        ["S", 0, -56, "#a2a2ae"],
        ["W", -56, 0, "#e6e3de"],
      ];
      ctx.font = "700 12px var(--font-sans), sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const [lbl, x, y, col] of cardinals) {
        const p = project({ x, y, z: 0.5 });
        if (p) {
          ctx.fillStyle = col;
          ctx.fillText(lbl, p.sx, p.sy);
        }
      }

      // 2. Cast shadows onto the ground plane (z = 0.02)
      if (sun.altitude > 0.3) {
        const shadowAlpha = Math.min(0.62, 0.25 + (sun.altitude / 90) * 0.45);
        const shadowColor = `rgba(6, 9, 16, ${shadowAlpha.toFixed(2)})`;
        for (const b of buildings) {
          const poly = buildingShadowPolygon(b.footprint, b.height, sun.altitude, sun.azimuth);
          if (!poly) continue;
          drawPoly3D(
            poly.map((p) => ({ x: p.x, y: p.y, z: 0.03 })),
            shadowColor,
          );
        }

        // Subject's own shadow line on the ground
        const subjTip = projectShadowPoint({ x: 0, y: 0 }, subjectHeight, sun.altitude, sun.azimuth, 45);
        const oProj = project({ x: 0, y: 0, z: 0.05 });
        const tProj = subjTip ? project({ x: subjTip.x, y: subjTip.y, z: 0.05 }) : null;
        if (oProj && tProj) {
          ctx.strokeStyle = "rgba(10, 12, 20, 0.85)";
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(oProj.sx, oProj.sy);
          ctx.lineTo(tProj.sx, tProj.sy);
          ctx.stroke();
        }
      }

      // 3. Collect all 3D building faces + painter's sort (back-to-front by camera depth)
      interface FaceItem {
        pts: Vec3[];
        depth: number;
        fill: string;
        stroke: string;
      }
      const faces: FaceItem[] = [];

      const sunColorWarmth = phase === "golden" ? [255, 198, 146] : phase === "day" ? [232, 238, 248] : [130, 152, 195];

      for (const b of buildings) {
        const fp = b.footprint;
        const h = b.height;
        const isWall = b.kind === "wall";
        const baseTint = isWall ? [138, 126, 118] : [108, 116, 134];

        // Compute signed area to orient outward wall normals consistently
        let area2 = 0;
        for (let i = 0; i < fp.length; i++) {
          const p0 = fp[i];
          const p1 = fp[(i + 1) % fp.length];
          area2 += p0.x * p1.y - p1.x * p0.y;
        }
        const ccw = area2 >= 0;

        // Walls
        for (let i = 0; i < fp.length; i++) {
          const p0 = fp[i];
          const p1 = fp[(i + 1) % fp.length];
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = ccw ? dy / len : -dy / len;
          const ny = ccw ? -dx / len : dx / len;
          const dot = sun.altitude > 0 ? Math.max(0, nx * sv.x + ny * sv.y) : 0;
          const lit = 0.28 + dot * 0.72;
          const r = Math.min(255, Math.round((baseTint[0] * 0.65 + sunColorWarmth[0] * 0.35 * dot) * lit + 18));
          const g = Math.min(255, Math.round((baseTint[1] * 0.65 + sunColorWarmth[1] * 0.35 * dot) * lit + 18));
          const bl = Math.min(255, Math.round((baseTint[2] * 0.65 + sunColorWarmth[2] * 0.35 * dot) * lit + 22));

          const quad: Vec3[] = [
            { x: p0.x, y: p0.y, z: 0 },
            { x: p1.x, y: p1.y, z: 0 },
            { x: p1.x, y: p1.y, z: h },
            { x: p0.x, y: p0.y, z: h },
          ];
          const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2, z: h / 2 };
          const mp = project(mid);
          if (mp) {
            faces.push({
              pts: quad,
              depth: mp.depth,
              fill: `rgb(${r},${g},${bl})`,
              stroke: "rgba(20,24,32,0.45)",
            });
          }
        }

        // Roof
        const roofPts = fp.map((p) => ({ x: p.x, y: p.y, z: h }));
        const cx = fp.reduce((s, p) => s + p.x, 0) / fp.length;
        const cy = fp.reduce((s, p) => s + p.y, 0) / fp.length;
        const rp = project({ x: cx, y: cy, z: h });
        if (rp) {
          const roofDot = sun.altitude > 0 ? Math.max(0, sv.z) : 0;
          const lit = 0.38 + roofDot * 0.62;
          const r = Math.min(255, Math.round((baseTint[0] * 0.7 + sunColorWarmth[0] * 0.3 * roofDot) * lit + 24));
          const g = Math.min(255, Math.round((baseTint[1] * 0.7 + sunColorWarmth[1] * 0.3 * roofDot) * lit + 24));
          const bl = Math.min(255, Math.round((baseTint[2] * 0.7 + sunColorWarmth[2] * 0.3 * roofDot) * lit + 28));
          faces.push({
            pts: roofPts,
            depth: rp.depth - 0.5,
            fill: `rgb(${r},${g},${bl})`,
            stroke: "rgba(255,255,255,0.16)",
          });
        }
      }

      faces.sort((a, b) => b.depth - a.depth);
      for (const f of faces) {
        drawPoly3D(f.pts, f.fill, f.stroke, 1);
      }

      // 4. Center subject / camera stand figure
      const feet = project({ x: 0, y: 0, z: 0 });
      const head = project({ x: 0, y: 0, z: Math.max(1.2, subjectHeight) });
      if (feet && head) {
        ctx.strokeStyle = inShade ? "#7fb2e5" : "#f2ab84";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(feet.sx, feet.sy);
        ctx.lineTo(head.sx, head.sy);
        ctx.stroke();
        ctx.fillStyle = inShade ? "#7fb2e5" : "#f2ab84";
        ctx.beginPath();
        ctx.arc(head.sx, head.sy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. 3D Sky Dome Sun Trajectory Arcs (solstices dashed + today bold)
      const drawArc3D = (arc: { v: Vec3; hour?: number }[], color: string, width: number, dash: number[] = []) => {
        if (arc.length < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        for (const pt of arc) {
          const p = project(pt.v);
          if (!p) continue;
          if (!started) {
            ctx.moveTo(p.sx, p.sy);
            started = true;
          } else {
            ctx.lineTo(p.sx, p.sy);
          }
        }
        ctx.stroke();
        ctx.restore();
      };

      drawArc3D(skyArcs.june, "rgba(255,255,255,0.22)", 1.2, [4, 4]);
      drawArc3D(skyArcs.dec, "rgba(255,255,255,0.18)", 1.2, [2, 4]);
      drawArc3D(skyArcs.today, "rgba(242, 171, 132, 0.9)", 2.6);

      // Hourly markers along today's 3D arc
      ctx.font = "600 10px monospace";
      ctx.textAlign = "center";
      for (const pt of skyArcs.today) {
        if (pt.hour === undefined) continue;
        const p = project(pt.v);
        if (!p) continue;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.fillText(`${pt.hour}h`, p.sx, p.sy - 8);
      }

      // 6. Live Sun Orb & incoming light ray to center subject
      const sun3d = { x: sv.x * 48, y: sv.y * 48, z: Math.max(0, sv.z) * 48 };
      const sunP = project(sun3d);
      if (sunP && Number.isFinite(sunP.sx) && Number.isFinite(sunP.sy) && sun.altitude > -2) {
        if (feet && sun.altitude > 0) {
          ctx.save();
          ctx.strokeStyle = phase === "golden" ? "rgba(255, 186, 118, 0.55)" : "rgba(255, 240, 196, 0.4)";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(sunP.sx, sunP.sy);
          ctx.lineTo(feet.sx, feet.sy);
          ctx.stroke();
          ctx.restore();
        }
        const glow = ctx.createRadialGradient(sunP.sx, sunP.sy, 3, sunP.sx, sunP.sy, 22);
        glow.addColorStop(0, phase === "golden" ? "#ffd29d" : "#fff7d6");
        glow.addColorStop(0.45, phase === "golden" ? "rgba(242,171,132,0.55)" : "rgba(255,230,150,0.45)");
        glow.addColorStop(1, "rgba(255,200,120,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sunP.sx, sunP.sy, 22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#fff7e0";
        ctx.beginPath();
        ctx.arc(sunP.sx, sunP.sy, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    draw();
    let rafResize = 0;
    const obs = new ResizeObserver(() => {
      cancelAnimationFrame(rafResize);
      rafResize = requestAnimationFrame(draw);
    });
    obs.observe(wrap);
    return () => {
      cancelAnimationFrame(rafResize);
      obs.disconnect();
    };
  }, [buildings, skyArcs, sun, cam, subjectHeight, inShade]);

  // Non-passive wheel listener for smooth zoom without browser console warnings
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setCam((c) => ({ ...c, dist: Math.max(45, Math.min(185, c.dist + e.deltaY * 0.08)) }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="card overflow-hidden">
      {/* Top 3D controls bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-ink">
          <Building2 size={14} className="text-accent" /> 3D Sun &amp; Building Shadows
        </span>

        <div className="flex items-center gap-1 rounded-lg bg-bg p-0.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setOsmBuildings(null);
                setPreset(p.id);
              }}
              className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${
                !osmBuildings && preset === p.id ? "bg-tint font-medium text-accent" : "text-dim hover:text-ink"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          className={`btn btn-sm h-6 px-2 text-[11px] ${osmBuildings ? "bg-tint text-accent" : ""}`}
          onClick={fetchNearbyBuildings}
          disabled={loadingOsm}
          title="Load real OpenStreetMap building footprints within 110m of your map pin"
        >
          <Compass size={12} /> {loadingOsm ? "Loading OSM…" : osmBuildings ? `Real OSM (${osmBuildings.length})` : "Load real nearby buildings"}
        </button>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            className={`btn btn-sm h-6 px-2 text-[11px] ${playing ? "btn-primary" : ""}`}
            onClick={() => setPlaying((v) => !v)}
            title="Animate sun & shadows through the day"
          >
            {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? "Pause" : "Animate day"}
          </button>
          <button
            className="btn btn-ghost btn-sm h-6 px-2 text-[11px]"
            onClick={() => setCam({ yaw: 38, pitch: 34, dist: 105 })}
            title="Isometric view"
          >
            <Eye size={12} /> Iso
          </button>
          <button
            className="btn btn-ghost btn-sm h-6 px-2 text-[11px]"
            onClick={() => setCam({ yaw: 0, pitch: 82, dist: 115 })}
            title="Top-down plan view"
          >
            Top
          </button>
          <button
            className="btn btn-ghost btn-sm h-6 px-2 text-[11px]"
            onClick={() => setCam({ yaw: 20, pitch: 12, dist: 72 })}
            title="Street-level eye view"
          >
            Street
          </button>
        </div>
      </div>

      {/* Interactive 3D Canvas */}
      <div
        ref={wrapRef}
        className="relative w-full cursor-grab select-none active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch };
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag) return;
          const dx = e.clientX - drag.x;
          const dy = e.clientY - drag.y;
          const nextYaw = (drag.yaw - dx * 0.45 + 360) % 360;
          const nextPitch = Math.max(8, Math.min(86, drag.pitch + dy * 0.35));
          setCam((c) => ({
            ...c,
            yaw: nextYaw,
            pitch: nextPitch,
          }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        <canvas ref={canvasRef} className="block h-[370px] w-full" />

        {/* Live Subject Shade Badge */}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/65 px-3 py-1 text-[11px] backdrop-blur-sm">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ background: sun.altitude <= 0 ? "#8f9bb0" : inShade ? "#7fb2e5" : "#f2ab84" }}
          />
          <span className="font-medium text-white">
            {sun.altitude <= 0
              ? "Sun below horizon"
              : inShade
                ? "Center subject is in BUILDING SHADE (open shade)"
                : "Center subject is in DIRECT SUNLIGHT"}
          </span>
        </div>

        <div className="pointer-events-none absolute bottom-2 right-3 rounded bg-black/55 px-2 py-0.5 text-[10px] text-white/80">
          Drag to orbit 360° · Scroll to zoom
        </div>
      </div>

      {/* Bottom tuning bar for building height & street alignment */}
      <div className="flex flex-wrap items-center gap-4 border-t border-line bg-panel px-3 py-2 text-[11px] text-dim">
        <label className="flex items-center gap-2">
          <span>Building height:</span>
          <input
            type="range"
            min={0.4}
            max={2.4}
            step={0.1}
            value={heightScale}
            onChange={(e) => setHeightScale(Number(e.target.value))}
            className="w-24 accent-[var(--accent)]"
          />
          <span className="w-8 font-mono text-ink">{heightScale.toFixed(1)}×</span>
        </label>

        {!osmBuildings && (
          <label className="flex items-center gap-2">
            <span>Street angle:</span>
            <input
              type="range"
              min={0}
              max={360}
              step={5}
              value={sceneRot}
              onChange={(e) => setSceneRot(Number(e.target.value))}
              className="w-24 accent-[var(--accent)]"
            />
            <span className="w-8 font-mono text-ink">{sceneRot}°</span>
          </label>
        )}

        <button
          className="btn btn-ghost btn-sm ml-auto h-6 px-2 text-[11px]"
          onClick={() => {
            setHeightScale(1);
            setSceneRot(0);
            setCam({ yaw: 38, pitch: 34, dist: 105 });
          }}
        >
          <RotateCcw size={11} /> Reset view
        </button>
      </div>
    </div>
  );
}
