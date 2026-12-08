import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CloudRain, Pause, Play, Radio, RefreshCw, Wind } from "lucide-react";
import {
  fetchAllRadarFeeds,
  fetchForecastGrid,
  type ForecastGrid,
  type RadarFeeds,
  type RadarFrame,
} from "../sun/weather";

type RadarSource = "forecast_rain" | "forecast_cloud" | "noaa_rain" | "noaa_ir";

const SOURCE_META: Record<
  RadarSource,
  { label: string; legendLeft: string; legendRight: string; gradient: string; note: string; isForecast: boolean }
> = {
  forecast_rain: {
    label: "Future Rain (+48h)",
    legendLeft: "Light",
    legendRight: "Heavy",
    gradient: "linear-gradient(90deg, #38bdf8 0%, #22c55e 32%, #facc15 62%, #f97316 82%, #e879f9 100%)",
    note: "NOAA GFS / ECMWF future rainfall + wind flow (next 48h)",
    isForecast: true,
  },
  forecast_cloud: {
    label: "Future Clouds (+48h)",
    legendLeft: "Clear",
    legendRight: "Overcast",
    gradient: "linear-gradient(90deg, rgba(148,163,184,0.15) 0%, #93c5fd 50%, #f1f5f9 100%)",
    note: "NOAA GFS / ECMWF future cloud deck + wind flow (next 48h)",
    isForecast: true,
  },
  noaa_rain: {
    label: "Live Satellite Rain",
    legendLeft: "Light",
    legendRight: "Heavy",
    gradient: "linear-gradient(90deg, #38bdf8 0%, #22c55e 35%, #facc15 65%, #f97316 85%, #e879f9 100%)",
    note: "NOAA Enterprise Rain Rate · live past 3h satellite",
    isForecast: false,
  },
  noaa_ir: {
    label: "Live Storm IR",
    legendLeft: "Mid cloud",
    legendRight: "Deep storm",
    gradient: "linear-gradient(90deg, #94a3b8 0%, #38bdf8 30%, #22c55e 52%, #facc15 72%, #ef4444 88%, #ffffff 100%)",
    note: "NOAA/SSEC Global Infrared (Himawari-9 / GOES / Meteosat)",
    isForecast: false,
  },
};

function sampleBilinear(arr: number[], rows: number, cols: number, fx: number, fy: number): number {
  const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
  const x1 = Math.min(cols - 1, x0 + 1);
  const y1 = Math.min(rows - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const v00 = arr[y0 * cols + x0] ?? 0;
  const v10 = arr[y0 * cols + x1] ?? 0;
  const v01 = arr[y1 * cols + x0] ?? 0;
  const v11 = arr[y1 * cols + x1] ?? 0;
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

/** Map rainfall mm/h & probability (%) into classic radar RGBA colors. */
function rainColor(mm: number, prob: number): [number, number, number, number] {
  // Effective rain score blends actual mm/h with probability so approaching rain shows smoothly
  if (mm < 0.05 && prob < 35) return [0, 0, 0, 0];
  if (mm < 0.05) {
    // Faint rain-risk mist (35–100% prob with trace mm)
    const a = Math.round(((prob - 35) / 65) * 95);
    return [56, 189, 248, a];
  }
  const stops: [number, number, number, number, number][] = [
    [0.05, 56, 189, 248, 125], // cyan light drizzle
    [0.5, 34, 197, 94, 185], // emerald light-mod rain
    [2.0, 250, 204, 21, 215], // yellow moderate rain
    [5.5, 249, 115, 22, 232], // orange heavy rain
    [12.0, 232, 121, 249, 245], // magenta downpour
  ];
  if (mm >= stops[stops.length - 1][0]) {
    const last = stops[stops.length - 1];
    return [last[1], last[2], last[3], last[4]];
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (mm >= a[0] && mm <= b[0]) {
      const t = (mm - a[0]) / (b[0] - a[0]);
      return [
        Math.round(a[1] + (b[1] - a[1]) * t),
        Math.round(a[2] + (b[2] - a[2]) * t),
        Math.round(a[3] + (b[3] - a[3]) * t),
        Math.round(a[4] + (b[4] - a[4]) * t),
      ];
    }
  }
  return [56, 189, 248, 120];
}

/** Render a smooth bilinear-interpolated forecast radar canvas + subtle wind flow arrows. */
function renderForecastFrameToDataUrl(
  grid: ForecastGrid,
  hourIdx: number,
  mode: "rain" | "cloud",
  showWind: boolean,
): string {
  const W = 288;
  const H = 224;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(W, H);
  const data = img.data;
  const { rows, cols } = grid;
  const pMm = grid.precipMm[hourIdx] ?? [];
  const pProb = grid.precipProb[hourIdx] ?? [];
  const cld = grid.cloud[hourIdx] ?? [];

  for (let y = 0; y < H; y++) {
    const fy = (y / (H - 1)) * (rows - 1);
    // Soft feathered border fade (outer 10% fades cleanly to transparent so no hard box edges)
    const vy = Math.min(y / (H * 0.11), (H - 1 - y) / (H * 0.11), 1);
    for (let x = 0; x < W; x++) {
      const fx = (x / (W - 1)) * (cols - 1);
      const vx = Math.min(x / (W * 0.11), (W - 1 - x) / (W * 0.11), 1);
      const edgeFade = Math.max(0, Math.min(1, vx * vy));

      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      if (mode === "rain") {
        const mm = sampleBilinear(pMm, rows, cols, fx, fy);
        const pr = sampleBilinear(pProb, rows, cols, fx, fy);
        [r, g, b, a] = rainColor(mm, pr);
      } else {
        const c = sampleBilinear(cld, rows, cols, fx, fy);
        if (c >= 18) {
          const t = Math.min(1, (c - 18) / 82);
          r = Math.round(147 + t * 98);
          g = Math.round(197 + t * 48);
          b = Math.round(253 - t * 8);
          a = Math.round(t * 175);
        }
      }

      const idx = (y * W + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(a * edgeFade);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Overlay crisp wind flow direction arrows so users see where rain/clouds are drifting
  if (showWind) {
    const wSpd = grid.windKmh[hourIdx] ?? [];
    const wDir = grid.windDir[hourIdx] ?? [];
    ctx.strokeStyle = "rgba(255, 255, 255, 0.52)";
    ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
    ctx.lineWidth = 1.25;
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const idx = r * cols + c;
        const spd = wSpd[idx] ?? 0;
        const dirFrom = wDir[idx] ?? 0;
        if (spd < 3) continue;
        // Wind blows FROM dirFrom -> TO dirFrom + 180°
        const rad = (((dirFrom + 180) - 90) * Math.PI) / 180;
        const cx = (c / (cols - 1)) * W;
        const cy = (r / (rows - 1)) * H;
        const len = Math.max(7, Math.min(18, spd * 0.55));
        const dx = Math.cos(rad) * len;
        const dy = Math.sin(rad) * len;
        ctx.beginPath();
        ctx.moveTo(cx - dx * 0.45, cy - dy * 0.45);
        ctx.lineTo(cx + dx * 0.55, cy + dy * 0.55);
        ctx.stroke();

        // Tiny arrowhead
        const tipX = cx + dx * 0.55;
        const tipY = cy + dy * 0.55;
        const head = 3.6;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(rad - 0.55), tipY - head * Math.sin(rad - 0.55));
        ctx.lineTo(tipX - head * Math.cos(rad + 0.55), tipY - head * Math.sin(rad + 0.55));
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  return canvas.toDataURL("image/png");
}

function formatForecastLabel(isoHour: string, baseNowMs: number): string {
  const dt = new Date(`${isoHour}:00`);
  if (isNaN(dt.getTime())) return isoHour;
  const diffHrs = Math.round((dt.getTime() - baseNowMs) / 3_600_000);
  const hhmm = isoHour.slice(11, 16);
  const day = dt.toLocaleDateString([], { weekday: "short" });
  if (diffHrs <= 0 && diffHrs >= -1) return `Now · ${hhmm}`;
  if (diffHrs > 0) return `+${diffHrs}h · ${day} ${hhmm}`;
  return `${day} ${hhmm}`;
}

export function WeatherRadarMap({
  lat,
  lng,
  selectedTime,
  onPickLocation,
}: {
  lat: number;
  lng: number;
  selectedTime?: string;
  onPickLocation: (lat: number, lng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const activeTileRef = useRef<L.TileLayer | null>(null);
  const prevTileRef = useRef<L.TileLayer | null>(null);
  const forecastOverlayRef = useRef<L.ImageOverlay | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  const [source, setSource] = useState<RadarSource>("forecast_rain");
  const [forecastGrid, setForecastGrid] = useState<ForecastGrid | null>(null);
  const [feeds, setFeeds] = useState<RadarFeeds | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showWind, setShowWind] = useState(true);
  const [opacity, setOpacity] = useState(0.78);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Initialize Leaflet map with free dark-styled OSM basemap (zero API key!)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center: [lat, lng], zoom: 6, zoomControl: true });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap · NOAA GFS / ECMWF · SSEC RealEarth",
      maxZoom: 18,
      className: "radar-basemap-tiles",
    }).addTo(map);

    const marker = L.circleMarker([lat, lng], {
      radius: 7,
      fillColor: "#f2ab84",
      color: "#15161b",
      weight: 2.5,
      fillOpacity: 1,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      onPickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      activeTileRef.current = null;
      prevTileRef.current = null;
      forecastOverlayRef.current = null;
    };
  }, []);

  // Re-center when user searches a new city
  useEffect(() => {
    const map = mapRef.current;
    const m = markerRef.current;
    if (!map || !m) return;
    m.setLatLng([lat, lng]);
    const c = map.getCenter();
    if (Math.hypot(c.lat - lat, c.lng - lng) > 0.01) {
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  }, [lat, lng]);

  // Fetch Future Forecast Grid (centered on rounded 0.25° region) + Live NOAA satellite feeds
  const regionLat = Math.round(lat * 4) / 4;
  const regionLng = Math.round(lng * 4) / 4;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    Promise.allSettled([fetchForecastGrid(regionLat, regionLng), fetchAllRadarFeeds()])
      .then(([gridRes, liveRes]) => {
        if (!alive) return;
        if (gridRes.status === "fulfilled") {
          setForecastGrid(gridRes.value);
        } else {
          setErr("Future forecast grid unavailable offline");
        }
        if (liveRes.status === "fulfilled") {
          setFeeds(liveRes.value);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [regionLat, regionLng, reloadNonce]);

  // Slice Future Forecast frames from current hour -> next 48 hours
  const forecastIndices = useMemo(() => {
    if (!forecastGrid?.times.length) return [] as number[];
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const nowKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:00`;
    let start = forecastGrid.times.findIndex((t) => t >= nowKey);
    if (start < 0) start = 0;
    const end = Math.min(forecastGrid.times.length, start + 49);
    const list: number[] = [];
    for (let i = start; i < end; i++) list.push(i);
    return list;
  }, [forecastGrid]);

  const liveFrames: RadarFrame[] = feeds
    ? source === "noaa_rain"
      ? feeds.noaaGlobalRain
      : feeds.noaaStormClouds
    : [];

  const isForecastMode = SOURCE_META[source].isForecast;
  const totalFrames = isForecastMode ? forecastIndices.length : liveFrames.length;

  // Sync radar frame when user clicks a specific hour in the Hourly Forecast or 7-Day panel
  useEffect(() => {
    if (!isForecastMode || !forecastGrid || !selectedTime || !forecastIndices.length) return;
    const matchPos = forecastIndices.findIndex((hi) => forecastGrid.times[hi] === selectedTime);
    if (matchPos >= 0) {
      setPlaying(false);
      setFrameIdx(matchPos);
    }
  }, [selectedTime, isForecastMode, forecastGrid, forecastIndices]);

  // Reset frame index when switching between Forecast (start at Now = 0) vs Live (start at latest = end)
  useEffect(() => {
    setPlaying(false);
    if (isForecastMode) {
      if (forecastGrid && selectedTime) {
        const matchPos = forecastIndices.findIndex((hi) => forecastGrid.times[hi] === selectedTime);
        setFrameIdx(matchPos >= 0 ? matchPos : 0);
      } else {
        setFrameIdx(0);
      }
    } else if (liveFrames.length > 0) {
      setFrameIdx(liveFrames.length - 1);
    }
  }, [source, isForecastMode, liveFrames.length]);

  // Animation Play loop (faster 380ms for 48h future forecast, 750ms for live satellite)
  useEffect(() => {
    if (!playing || totalFrames < 2) return;
    const interval = isForecastMode ? 380 : 750;
    const id = window.setInterval(() => setFrameIdx((i) => (i + 1) % totalFrames), interval);
    return () => window.clearInterval(id);
  }, [playing, totalFrames, isForecastMode]);

  // Render active layer (Future Forecast Canvas Overlay OR Live Satellite Tile Layer)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const clearTileLayers = () => {
      if (activeTileRef.current) {
        map.removeLayer(activeTileRef.current);
        activeTileRef.current = null;
      }
      if (prevTileRef.current) {
        map.removeLayer(prevTileRef.current);
        prevTileRef.current = null;
      }
    };

    const clearForecastOverlay = () => {
      if (forecastOverlayRef.current) {
        map.removeLayer(forecastOverlayRef.current);
        forecastOverlayRef.current = null;
      }
    };

    if (isForecastMode) {
      clearTileLayers();
      const hi = forecastIndices[Math.min(frameIdx, forecastIndices.length - 1)];
      if (!forecastGrid || hi === undefined) {
        clearForecastOverlay();
        return;
      }
      const mode = source === "forecast_cloud" ? "cloud" : "rain";
      const dataUrl = renderForecastFrameToDataUrl(forecastGrid, hi, mode, showWind);
      const bounds = L.latLngBounds(forecastGrid.bounds);
      if (forecastOverlayRef.current) {
        forecastOverlayRef.current.setUrl(dataUrl);
        forecastOverlayRef.current.setBounds(bounds);
        forecastOverlayRef.current.setOpacity(opacity);
      } else {
        const ov = L.imageOverlay(dataUrl, bounds, { opacity, zIndex: 250 });
        ov.addTo(map);
        forecastOverlayRef.current = ov;
      }
      return;
    }

    // Live satellite tile mode
    clearForecastOverlay();
    const f = liveFrames[Math.min(frameIdx, liveFrames.length - 1)];
    if (!f) {
      clearTileLayers();
      return;
    }

    if (prevTileRef.current) {
      map.removeLayer(prevTileRef.current);
      prevTileRef.current = null;
    }
    const oldLayer = activeTileRef.current;
    const nextLayer = L.tileLayer(f.tileUrl, {
      opacity,
      zIndex: 250,
      maxNativeZoom: f.maxNativeZoom ?? 8,
      maxZoom: 18,
      crossOrigin: true,
    });
    prevTileRef.current = oldLayer;
    activeTileRef.current = nextLayer;
    nextLayer.addTo(map);

    let cleaned = false;
    const cleanupOld = () => {
      if (cleaned) return;
      cleaned = true;
      if (oldLayer && map.hasLayer(oldLayer)) map.removeLayer(oldLayer);
      if (prevTileRef.current === oldLayer) prevTileRef.current = null;
    };
    nextLayer.once("load", cleanupOld);
    const t = window.setTimeout(cleanupOld, 1400);
    return () => window.clearTimeout(t);
  }, [source, isForecastMode, forecastGrid, forecastIndices, liveFrames, frameIdx, showWind]);

  // Instant opacity updates without re-rendering
  useEffect(() => {
    forecastOverlayRef.current?.setOpacity(opacity);
    activeTileRef.current?.setOpacity(opacity);
  }, [opacity]);

  const meta = SOURCE_META[source];
  const nowMs = Date.now();
  const activeLabel = useMemo(() => {
    if (err) return err;
    if (loading && totalFrames === 0) return "Loading forecast radar…";
    if (isForecastMode) {
      const hi = forecastIndices[Math.min(frameIdx, Math.max(0, forecastIndices.length - 1))];
      const iso = hi !== undefined ? forecastGrid?.times[hi] : undefined;
      return iso ? formatForecastLabel(iso, nowMs) : "No forecast frames";
    }
    return liveFrames[Math.min(frameIdx, Math.max(0, liveFrames.length - 1))]?.label ?? "No live frames";
  }, [err, loading, totalFrames, isForecastMode, forecastIndices, forecastGrid, frameIdx, liveFrames]);

  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-3.5 py-2.5 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-ink">
          <Radio size={14} className="text-accent" />
          {isForecastMode ? "Future Forecast Radar" : "Live Satellite Radar"}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-bg p-0.5 text-[11px]">
            {(["forecast_rain", "forecast_cloud", "noaa_rain", "noaa_ir"] as RadarSource[]).map((id) => (
              <button
                key={id}
                onClick={() => setSource(id)}
                className={`rounded-md px-2 py-0.5 transition-colors ${
                  source === id ? "bg-tint font-medium text-accent" : "text-dim hover:text-ink"
                }`}
              >
                {SOURCE_META[id].label}
              </button>
            ))}
          </div>
          {isForecastMode && (
            <button
              className={`btn btn-sm h-6 px-2 text-[11px] ${showWind ? "bg-tint text-accent" : ""}`}
              onClick={() => setShowWind((v) => !v)}
              title="Toggle wind direction arrows"
            >
              <Wind size={11} /> Wind
            </button>
          )}
          <button
            className={`btn btn-sm h-6 px-2.5 text-[11px] ${playing ? "btn-primary" : ""}`}
            onClick={() => setPlaying((v) => !v)}
            disabled={totalFrames < 2}
          >
            {playing ? <Pause size={11} /> : <Play size={11} />}{" "}
            {playing ? "Pause" : isForecastMode ? "Play +48h" : "Play loop"}
          </button>
          <button
            className="btn btn-sm btn-icon h-6 w-6"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload radar data"
            aria-label="Reload radar data"
          >
            <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="relative">
        <div ref={containerRef} className="h-[340px] w-full sm:h-[380px]" />

        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center gap-2 rounded-lg bg-black/80 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-sm">
          <CloudRain size={13} className="text-[#7fb2e5]" />
          <span className="font-mono font-semibold">{activeLabel}</span>
          <span className="flex items-center gap-1 text-[10px]">
            <span className="text-white/65">{meta.legendLeft}</span>
            <span className="inline-block h-2 w-16 rounded-full" style={{ background: meta.gradient }} />
            <span className="text-white/65">{meta.legendRight}</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-panel px-3.5 py-2 text-[11px] text-dim">
        <div className="flex min-w-[180px] flex-1 items-center gap-2">
          <span className="shrink-0">{isForecastMode ? "Forecast (+48h)" : "Past → Live"}</span>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalFrames - 1)}
            value={Math.min(frameIdx, Math.max(0, totalFrames - 1))}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            className="flex-1 accent-[var(--accent)]"
          />
          <span className="shrink-0 font-mono text-[10px]">
            {totalFrames ? `${Math.min(frameIdx + 1, totalFrames)}/${totalFrames}` : "0/0"}
          </span>
        </div>
        <span className="hidden text-[10px] text-dim xl:inline">{meta.note}</span>
        <label className="flex items-center gap-1.5">
          <span>Opacity</span>
          <input
            type="range"
            min={0.25}
            max={0.95}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="w-16 accent-[var(--accent)]"
          />
        </label>
      </div>
    </div>
  );
}
