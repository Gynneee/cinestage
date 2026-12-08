/**
 * Weather forecast types, WMO code labels, and photography/cinematography
 * shoot-condition scoring (Golden Hour Sky Quality, Drone/Stand Wind Safety, Dew Risk).
 */

import { checkLocalBridge } from "../cull/localFsClient";

export interface HourlyWeather {
  time: string; // "YYYY-MM-DDTHH:MM"
  temp: number;
  feelsLike: number;
  humidity: number;
  dewPoint: number;
  precipProb: number;
  precipMm: number;
  weatherCode: number;
  cloudTotal: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  visibilityM: number;
  windKmh: number;
  gustKmh: number;
  windDir: number;
  uv: number;
  pressure: number;
}

export interface DailyWeather {
  date: string; // "YYYY-MM-DD"
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipProbMax: number;
  precipSum: number;
  windMax: number;
  gustMax: number;
  uvMax: number;
}

export interface WeatherForecast {
  timezone: string;
  fetchedAt: number;
  current: {
    temp: number;
    feelsLike: number;
    humidity: number;
    precipMm: number;
    weatherCode: number;
    cloudCover: number;
    windKmh: number;
    gustKmh: number;
    windDir: number;
    pressure: number;
  };
  hourly: HourlyWeather[];
  daily: DailyWeather[];
}

export function wmoLabel(code: number): string {
  if (code === 0) return "Clear sky";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog / Mist";
  if (code >= 51 && code <= 55) return "Drizzle";
  if (code === 56 || code === 57) return "Freezing drizzle";
  if (code === 61) return "Light rain";
  if (code === 63) return "Moderate rain";
  if (code === 65) return "Heavy rain";
  if (code === 66 || code === 67) return "Freezing rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code === 80) return "Light showers";
  if (code === 81) return "Moderate showers";
  if (code === 82) return "Violent showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code === 95) return "Thunderstorm";
  if (code === 96 || code === 99) return "Thunderstorm + hail";
  return "Variable";
}

export function parseOpenMeteo(raw: any): WeatherForecast {
  const h = raw?.hourly ?? {};
  const d = raw?.daily ?? {};
  const c = raw?.current ?? {};

  const hourly: HourlyWeather[] = (h.time ?? []).map((t: string, i: number) => ({
    time: t,
    temp: Number(h.temperature_2m?.[i] ?? 0),
    feelsLike: Number(h.apparent_temperature?.[i] ?? 0),
    humidity: Number(h.relative_humidity_2m?.[i] ?? 0),
    dewPoint: Number(h.dew_point_2m?.[i] ?? 0),
    precipProb: Number(h.precipitation_probability?.[i] ?? 0),
    precipMm: Number(h.precipitation?.[i] ?? 0),
    weatherCode: Number(h.weather_code?.[i] ?? 0),
    cloudTotal: Number(h.cloud_cover?.[i] ?? 0),
    cloudLow: Number(h.cloud_cover_low?.[i] ?? 0),
    cloudMid: Number(h.cloud_cover_mid?.[i] ?? 0),
    cloudHigh: Number(h.cloud_cover_high?.[i] ?? 0),
    visibilityM: Number(h.visibility?.[i] ?? 10000),
    windKmh: Number(h.wind_speed_10m?.[i] ?? 0),
    gustKmh: Number(h.wind_gusts_10m?.[i] ?? 0),
    windDir: Number(h.wind_direction_10m?.[i] ?? 0),
    uv: Number(h.uv_index?.[i] ?? 0),
    pressure: Number(h.surface_pressure?.[i] ?? 1013),
  }));

  const daily: DailyWeather[] = (d.time ?? []).map((date: string, i: number) => ({
    date,
    weatherCode: Number(d.weather_code?.[i] ?? 0),
    tempMax: Number(d.temperature_2m_max?.[i] ?? 0),
    tempMin: Number(d.temperature_2m_min?.[i] ?? 0),
    precipProbMax: Number(d.precipitation_probability_max?.[i] ?? 0),
    precipSum: Number(d.precipitation_sum?.[i] ?? 0),
    windMax: Number(d.wind_speed_10m_max?.[i] ?? 0),
    gustMax: Number(d.wind_gusts_10m_max?.[i] ?? 0),
    uvMax: Number(d.uv_index_max?.[i] ?? 0),
  }));

  return {
    timezone: String(raw?.timezone ?? ""),
    fetchedAt: Date.now(),
    current: {
      temp: Number(c.temperature_2m ?? 0),
      feelsLike: Number(c.apparent_temperature ?? 0),
      humidity: Number(c.relative_humidity_2m ?? 0),
      precipMm: Number(c.precipitation ?? 0),
      weatherCode: Number(c.weather_code ?? 0),
      cloudCover: Number(c.cloud_cover ?? 0),
      windKmh: Number(c.wind_speed_10m ?? 0),
      gustKmh: Number(c.wind_gusts_10m ?? 0),
      windDir: Number(c.wind_direction_10m ?? 0),
      pressure: Number(c.surface_pressure ?? 1013),
    },
    hourly,
    daily,
  };
}

export interface ShootWeatherEval {
  skyQuality: { score: number; label: string; tone: "good" | "warn" | "bad" | "info" };
  windSafety: { label: string; tone: "good" | "warn" | "bad" };
  rainAlert: { active: boolean; text: string };
  fogRisk: boolean;
}

/**
 * Evaluate photography/video conditions for a given hour:
 * - High/mid clouds (20-75%) + low blocking clouds (< 35%) + dry = Vibrant golden-hour color.
 * - Heavy low clouds = Soft giant softbox overcast (great for portraits, muted sunset).
 * - Wind gusts > 35 km/h = unsafe for drones & unweighted light stands.
 * - Temp - DewPoint <= 2.5°C = lens fogging / mist likely.
 */
export function evaluateShootWeather(h: HourlyWeather): ShootWeatherEval {
  let skyScore = 70;
  let skyLabel = "Good sky";
  let skyTone: "good" | "warn" | "bad" | "info" = "good";

  if (h.precipMm >= 0.5 || h.precipProb >= 65 || h.weatherCode >= 61) {
    skyScore = 22;
    skyLabel = "Rain / Storm";
    skyTone = "bad";
  } else if (h.cloudLow >= 75) {
    skyScore = 48;
    skyLabel = "Soft overcast";
    skyTone = "info";
  } else if ((h.cloudHigh >= 20 || h.cloudMid >= 20) && h.cloudLow <= 40) {
    skyScore = 92;
    skyLabel = "Vibrant sunset sky";
    skyTone = "good";
  } else if (h.cloudTotal <= 15) {
    skyScore = 78;
    skyLabel = "Clear direct sun";
    skyTone = "good";
  } else {
    skyScore = 66;
    skyLabel = "Partly cloudy";
    skyTone = "warn";
  }

  const maxWind = Math.max(h.windKmh, h.gustKmh);
  const windSafety =
    maxWind >= 38
      ? { label: "High wind (no drone)", tone: "bad" as const }
      : maxWind >= 22
        ? { label: "Breezy (sandbag stands)", tone: "warn" as const }
        : { label: "Calm (drone safe)", tone: "good" as const };

  const rainAlert =
    h.precipMm >= 0.2 || h.precipProb >= 40
      ? { active: true, text: `Rain risk ${Math.round(h.precipProb)}% (${h.precipMm.toFixed(1)} mm/h)` }
      : { active: false, text: "Dry conditions" };

  const fogRisk = h.temp - h.dewPoint <= 2.5;

  return { skyQuality: { score: skyScore, label: skyLabel, tone: skyTone }, windSafety, rainAlert, fogRisk };
}

export async function fetchWeatherForecast(lat: number, lng: number): Promise<WeatherForecast> {
  // 1. Prefer CineStage local server proxy when running locally (cached + zero CORS)
  if (await checkLocalBridge()) {
    try {
      const r = await fetch(`/api/localfs/weather?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`);
      if (r.ok && (r.headers.get("content-type") ?? "").includes("application/json")) {
        return parseOpenMeteo(await r.json());
      }
    } catch {
      // fallback direct
    }
  }
  const omUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,surface_pressure` +
    `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,surface_pressure` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max` +
    `&timezone=auto&forecast_days=7`;
  const r2 = await fetch(omUrl);
  if (!r2.ok) throw new Error(`Weather HTTP ${r2.status}`);
  return parseOpenMeteo(await r2.json());
}

export interface RadarFrame {
  label: string;
  tileUrl: string;
  time?: number;
  maxNativeZoom?: number;
  tileSize?: number;
}

export interface RadarFeeds {
  noaaGlobalRain: RadarFrame[];
  noaaStormClouds: RadarFrame[];
  doppler: RadarFrame[];
  nexradUs: RadarFrame[];
}

function parseRealEarthTime(ts: string): Date | null {
  // Format: "YYYYMMDD.HHMMSS" in UTC
  const m = /^(\d{4})(\d{2})(\d{2})\.(\d{2})(\d{2})(\d{2})$/.exec(ts);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

function buildRealEarthFrames(product: string, rawTimes: string[] | undefined, count = 12): RadarFrame[] {
  if (!Array.isArray(rawTimes) || !rawTimes.length) return [];
  const slice = rawTimes.slice(-count);
  return slice.map((ts, idx) => {
    const dt = parseRealEarthTime(ts);
    const hhmm = dt ? dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : ts.slice(9, 13);
    const tag = idx === slice.length - 1 ? " (Live)" : "";
    const pathDate = ts.replace(".", "/");
    return {
      time: dt ? Math.floor(dt.getTime() / 1000) : undefined,
      label: `${hhmm}${tag}`,
      tileUrl: `https://realearth.ssec.wisc.edu/tiles/${product}/${pathDate}/{z}/{x}/{y}.png`,
      maxNativeZoom: 8,
      tileSize: 256,
    };
  });
}

/** Build NOAA NEXRAD animated frames (official US radar reflectivity via IEM/NOAA — US coverage only). */
export function getNoaaNexradFrames(): RadarFrame[] {
  const steps: [string, string][] = [
    ["-m50m", "NEXRAD -50m"],
    ["-m40m", "NEXRAD -40m"],
    ["-m30m", "NEXRAD -30m"],
    ["-m20m", "NEXRAD -20m"],
    ["-m10m", "NEXRAD -10m"],
    ["-m05m", "NEXRAD -5m"],
    ["", "NEXRAD Live"],
  ];
  return steps.map(([suffix, label]) => ({
    label,
    tileUrl: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913${suffix}/{z}/{x}/{y}.png`,
    maxNativeZoom: 12,
    tileSize: 256,
  }));
}

/** Fetch all live animated radar feeds: NOAA Global Rain Rate (global incl. Indonesia), NOAA Global Storm Clouds IR, RainViewer Doppler, and US NEXRAD. */
export async function fetchAllRadarFeeds(): Promise<RadarFeeds> {
  let payload: any = null;
  if (await checkLocalBridge()) {
    try {
      const r = await fetch("/api/localfs/radar");
      if (r.ok && (r.headers.get("content-type") ?? "").includes("application/json")) {
        payload = await r.json();
      }
    } catch {
      // fallback direct
    }
  }

  let realearth: Record<string, string[]> = payload?.realearth ?? {};
  let rainviewer: any = payload?.rainviewer ?? (payload?.radar ? payload : null);

  if (!Object.keys(realearth).length) {
    try {
      const r = await fetch("https://realearth.ssec.wisc.edu/api/times?products=NOAA-ERR,globalir-avn");
      if (r.ok) realearth = await r.json();
    } catch {
      // ignore
    }
  }
  if (!rainviewer) {
    try {
      const r = await fetch("https://api.rainviewer.com/public/weather-maps.json");
      if (r.ok) rainviewer = await r.json();
    } catch {
      // ignore
    }
  }

  // NOAA Enterprise Rain Rate (Global satellite rainfall, updated ~10-30m, 100% global incl. Indonesia/Asia)
  const noaaGlobalRain = buildRealEarthFrames("NOAA-ERR", realearth["NOAA-ERR"], 12);
  // NOAA/SSEC Global Infrared Storm Clouds (Himawari-9 + GOES + Meteosat mosaic)
  const noaaStormClouds = buildRealEarthFrames("globalir-avn", realearth["globalir-avn"], 12);

  // RainViewer ground Doppler radar (2026 public API uses 512px tiles, maxNativeZoom 7, Universal Blue scheme 2)
  const rvHost = rainviewer?.host || "https://tilecache.rainviewer.com";
  const rvPast: Array<{ time: number; path: string }> = rainviewer?.radar?.past ?? [];
  const rvNowcast: Array<{ time: number; path: string }> = rainviewer?.radar?.nowcast ?? [];
  const rvAll = [...rvPast, ...rvNowcast];
  const doppler: RadarFrame[] = rvAll.map((f, idx) => {
    const d = new Date(f.time * 1000);
    const hhmm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const tag = idx >= rvPast.length ? " (Fcst)" : idx === rvPast.length - 1 ? " (Live)" : "";
    return {
      time: f.time,
      label: `${hhmm}${tag}`,
      tileUrl: `${rvHost}${f.path}/512/{z}/{x}/{y}/2/1_1.png`,
      maxNativeZoom: 7,
      tileSize: 512,
    };
  });

  return {
    noaaGlobalRain,
    noaaStormClouds,
    doppler,
    nexradUs: getNoaaNexradFrames(),
  };
}

/** Backwards-compatible wrapper returning the best global precipitation radar frames. */
export async function fetchGlobalRadarFrames(): Promise<RadarFrame[]> {
  const feeds = await fetchAllRadarFeeds();
  if (feeds.noaaGlobalRain.length) return feeds.noaaGlobalRain;
  if (feeds.doppler.length) return feeds.doppler;
  throw new Error("Radar feed offline");
}

export interface ForecastGrid {
  bounds: [[number, number], [number, number]]; // [[south, west], [north, east]]
  rows: number;
  cols: number;
  times: string[]; // "YYYY-MM-DDTHH:MM"
  precipMm: number[][];
  precipProb: number[][];
  cloud: number[][];
  windKmh: number[][];
  windDir: number[][];
}

/** Fetch 72-hour future spatial forecast radar grid (NOAA GFS / ECMWF 9x7 mesh via Open-Meteo). */
export async function fetchForecastGrid(lat: number, lng: number): Promise<ForecastGrid> {
  if (await checkLocalBridge()) {
    try {
      const r = await fetch(
        `/api/localfs/forecast-grid?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      );
      if (r.ok && (r.headers.get("content-type") ?? "").includes("application/json")) {
        return (await r.json()) as ForecastGrid;
      }
    } catch {
      // direct fallback below
    }
  }

  const cLat = Math.round(lat * 4) / 4;
  const cLng = Math.round(lng * 4) / 4;
  const rows = 7;
  const cols = 9;
  const north = Math.min(82, cLat + 3.0);
  const south = Math.max(-82, cLat - 3.0);
  const west = cLng - 4.0;
  const east = cLng + 4.0;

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
  const res = await fetch(omUrl);
  if (!res.ok) throw new Error(`Forecast grid HTTP ${res.status}`);
  const raw = await res.json();
  const arr = Array.isArray(raw) ? raw : [raw];
  const times: string[] = arr[0]?.hourly?.time ?? [];
  const nPts = rows * cols;
  const precipMm: number[][] = [];
  const precipProb: number[][] = [];
  const cloud: number[][] = [];
  const windKmh: number[][] = [];
  const windDir: number[][] = [];

  for (let hi = 0; hi < times.length; hi++) {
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

  return {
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
}
