import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  CloudRain,
  Droplets,
  Eye,
  RefreshCw,
  Sparkles,
  Sun,
  Wind,
} from "lucide-react";
import { db } from "../../store/db";
import { toast } from "../../store/ui";
import { navigate } from "../../app/router";
import { onLiquidMove } from "../../lib/liquid";
import { LocationSearch } from "../../components/LocationSearch";
import {
  evaluateShootWeather,
  fetchWeatherForecast,
  wmoLabel,
  type WeatherForecast,
} from "../sun/weather";
import {
  CloudLayersVisual,
  DewPointVisual,
  HeroRainOverlay,
  HourlyTempRainChart,
  isRainyHour,
  PressureDial,
  UvArcGauge,
  WeatherSceneIcon,
  WindCompassGauge,
} from "./WeatherVisuals";
import { WeatherRadarMap } from "./WeatherRadarMap";
import type { Project } from "../../types";

const DEFAULT_LOC = { lat: -6.2088, lng: 106.8456, label: "Jakarta (default)" };

function heroGradient(code: number, hour: number, raining: boolean): string {
  const isNight = hour < 6 || hour >= 19;
  if (code >= 95) return "linear-gradient(135deg, #1b2236 0%, #2c3552 55%, #463a5c 100%)";
  if (raining || (code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return "linear-gradient(135deg, #16263d 0%, #243e5e 55%, #315375 100%)";
  }
  if (isNight) return "linear-gradient(135deg, #0f172a 0%, #1d2948 55%, #26365e 100%)";
  if (hour >= 16 && hour <= 18) return "linear-gradient(135deg, #27375a 0%, #6d474d 55%, #b8734d 100%)";
  if (code === 3 || code === 45 || code === 48) {
    return "linear-gradient(135deg, #2b3547 0%, #435269 60%, #5b6d82 100%)";
  }
  return "linear-gradient(135deg, #1e4b85 0%, #2c6aa8 55%, #4c8ec4 100%)";
}

export default function WeatherModule({ project }: { project: Project }) {
  const [lat, setLat] = useState(project.location?.lat ?? DEFAULT_LOC.lat);
  const [lng, setLng] = useState(project.location?.lng ?? DEFAULT_LOC.lng);
  const [label, setLabel] = useState(project.location?.label ?? DEFAULT_LOC.label);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedHourNum, setSelectedHourNum] = useState(() => new Date().getHours());

  const [forecast, setForecast] = useState<WeatherForecast | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  // Sync if jumped from Sun & Light with a temporary un-saved location
  useEffect(() => {
    const raw = sessionStorage.getItem("cinestage:weather-loc");
    if (!raw) return;
    sessionStorage.removeItem("cinestage:weather-loc");
    try {
      const parsed = JSON.parse(raw);
      if (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
        setLat(parsed.lat);
        setLng(parsed.lng);
        if (parsed.label) setLabel(parsed.label);
        if (parsed.dateStr) setSelectedDate(parsed.dateStr);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (project.location) {
      setLat(project.location.lat);
      setLng(project.location.lng);
      setLabel(project.location.label ?? `${project.location.lat.toFixed(3)}, ${project.location.lng.toFixed(3)}`);
    }
  }, [project.location?.lat, project.location?.lng, project.location?.label]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchWeatherForecast(lat, lng)
      .then((d) => {
        if (!alive) return;
        setForecast(d);
        if (d.daily.length && !d.daily.some((x) => x.date === selectedDate)) {
          setSelectedDate(d.daily[0].date);
        }
      })
      .catch((e: any) => {
        if (alive) setError(e?.message ?? "Weather forecast unavailable offline.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [lat, lng, nonce]);

  const dayHours = useMemo(() => {
    if (!forecast) return [];
    const list = forecast.hourly.filter((h) => h.time.startsWith(selectedDate));
    return list.length ? list : forecast.hourly.slice(0, 24);
  }, [forecast, selectedDate]);

  const activeHour = useMemo(() => {
    if (!dayHours.length) return null;
    const key = `${selectedDate}T${String(selectedHourNum).padStart(2, "0")}:00`;
    return dayHours.find((h) => h.time === key) ?? dayHours[Math.min(selectedHourNum, dayHours.length - 1)] ?? dayHours[0];
  }, [dayHours, selectedDate, selectedHourNum]);

  const activeDay = useMemo(
    () => forecast?.daily.find((d) => d.date === selectedDate) ?? forecast?.daily[0] ?? null,
    [forecast, selectedDate],
  );

  const evalRes = useMemo(() => (activeHour ? evaluateShootWeather(activeHour) : null), [activeHour]);

  // Week-wide temperature bounds for Samsung/Apple-style proportional 7-day temperature range bars
  const weekBounds = useMemo(() => {
    if (!forecast?.daily.length) return { min: 15, max: 35 };
    return {
      min: Math.min(...forecast.daily.map((d) => d.tempMin)),
      max: Math.max(...forecast.daily.map((d) => d.tempMax)),
    };
  }, [forecast]);

  const saveLocationToProject = async () => {
    await db.projects.update(project.id, {
      location: { lat, lng, label },
      updatedAt: Date.now(),
    });
    toast("Saved as project location", "good");
  };

  const hrInt = activeHour ? Number(activeHour.time.slice(11, 13)) : selectedHourNum;
  const isNight = hrInt < 6 || hrInt >= 19;

  return (
    <div className="flex h-full flex-col bg-bg">
      {/* Clean Top Toolbar */}
      <header className="relative z-[500] flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <LocationSearch
          onSelect={(loc) => {
            setLat(loc.lat);
            setLng(loc.lng);
            setLabel(loc.label);
          }}
        />

        <button
          className="btn btn-sm"
          onClick={() => setNonce((n) => n + 1)}
          disabled={loading}
          title="Refresh forecast"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </button>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            className="btn btn-sm"
            onPointerMove={onLiquidMove}
            onClick={() => navigate({ projectId: project.id, module: "sun" })}
          >
            <Sun size={14} className="text-accent" /> Sun &amp; Shadows
          </button>
          <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={saveLocationToProject}>
            <BookmarkCheck size={14} /> Save location
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="w-full space-y-4 p-4">
          {error && (
            <div className="card border-bad/40 bg-bad/10 p-4 text-xs text-bad">
              {error} — Please check your internet connection and click Refresh.
            </div>
          )}

          {!forecast && loading && (
            <div className="space-y-4">
              <div className="h-44 animate-pulse rounded-2xl bg-card" />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="h-60 animate-pulse rounded-xl bg-card lg:col-span-7" />
                <div className="h-60 animate-pulse rounded-xl bg-card lg:col-span-5" />
              </div>
            </div>
          )}

          {forecast && activeHour && evalRes && (
            <>
              {/* 1. Samsung / Windows Weather-inspired Atmospheric Hero Banner */}
              <section
                className="relative overflow-hidden rounded-2xl border border-white/10 p-5 text-white shadow-lg sm:p-6"
                style={{ background: heroGradient(activeHour.weatherCode, hrInt, isRainyHour(activeHour)) }}
              >
                {isRainyHour(activeHour) && (
                  <HeroRainOverlay
                    precipProb={activeHour.precipProb}
                    precipMm={activeHour.precipMm}
                    weatherCode={activeHour.weatherCode}
                  />
                )}
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <WeatherSceneIcon code={activeHour.weatherCode} isNight={isNight} size={68} />
                    <div>
                      <div className="text-xs font-medium text-white/75">
                        {label} · {activeHour.time.slice(0, 10)} {activeHour.time.slice(11, 16)}
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-3">
                        <span className="font-mono text-5xl font-semibold tracking-tight">
                          {Math.round(activeHour.temp)}°
                        </span>
                        <span className="text-base font-medium text-white/90">{wmoLabel(activeHour.weatherCode)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs text-white/80">
                        <span>Feels like {Math.round(activeHour.feelsLike)}°</span>
                        {activeDay && (
                          <span className="font-mono">
                            H: {Math.round(activeDay.tempMax)}° · L: {Math.round(activeDay.tempMin)}°
                          </span>
                        )}
                        <span className="font-mono">NOAA GFS / Open-Meteo</span>
                      </div>
                    </div>
                  </div>

                  {/* Pro Cinematography / Drone Readiness Pills */}
                  <div className="flex flex-col items-start gap-1.5 sm:items-end">
                    <div className="flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 text-xs font-medium backdrop-blur-md">
                        <Sparkles size={13} className="text-[#fbbf24]" />
                        {evalRes.skyQuality.label} · {evalRes.skyQuality.score}/100
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 text-xs font-medium backdrop-blur-md">
                        <Wind size={13} className="text-[#7dd3fc]" />
                        {evalRes.windSafety.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {evalRes.rainAlert.active && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/35 px-3 py-1 text-xs font-medium text-red-100 backdrop-blur-md">
                          <AlertTriangle size={13} /> {evalRes.rainAlert.text}
                        </span>
                      )}
                      {evalRes.fogRisk && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/35 px-3 py-1 text-xs font-medium text-amber-100 backdrop-blur-md">
                          <Droplets size={13} /> Lens condensation / fog risk
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* 2. Hourly Temperature & Rain Curve (Left) + 7-Day Visual Forecast (Right) */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="card flex flex-col justify-between p-4 lg:col-span-7">
                  <div className="mb-2 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-ink">Hourly Temperature &amp; Rain Forecast</h2>
                      <p className="text-[11px] text-dim">Click any hour to inspect its wind, clouds, UV, and dew point below</p>
                    </div>
                    <span className="chip font-mono text-accent">{activeHour.time.slice(11, 16)}</span>
                  </div>
                  <HourlyTempRainChart
                    hours={dayHours}
                    selectedTime={activeHour.time}
                    onSelectHour={(h) => setSelectedHourNum(Number(h.time.slice(11, 13)))}
                  />
                </div>

                {/* 7-Day Forecast with proportional temperature range bars */}
                <div className="card p-4 lg:col-span-5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-ink">7-Day Forecast</h2>
                    <span className="text-[11px] text-dim">Click a day</span>
                  </div>
                  <div className="space-y-1">
                    {forecast.daily.map((d, idx) => {
                      const on = d.date === selectedDate;
                      const dayName =
                        idx === 0
                          ? "Today"
                          : new Date(`${d.date}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric" });
                      const span = Math.max(1, weekBounds.max - weekBounds.min);
                      const leftPct = ((d.tempMin - weekBounds.min) / span) * 100;
                      const widthPct = Math.max(8, ((d.tempMax - d.tempMin) / span) * 100);

                      return (
                        <button
                          key={d.date}
                          onClick={() => setSelectedDate(d.date)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                            on ? "bg-tint text-ink" : "hover:bg-fill/60"
                          }`}
                        >
                          <span className={`w-16 shrink-0 text-left font-medium ${on ? "text-accent" : "text-ink"}`}>
                            {dayName}
                          </span>
                          <WeatherSceneIcon code={d.weatherCode} size={22} />
                          <span className="w-10 shrink-0 font-mono text-[11px] text-[#7fb2e5]">
                            {d.precipProbMax > 0 ? `${Math.round(d.precipProbMax)}%` : ""}
                          </span>
                          <span className="w-7 shrink-0 text-right font-mono text-dim">{Math.round(d.tempMin)}°</span>
                          <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-bg">
                            <div
                              className="absolute bottom-0 top-0 rounded-full"
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                background: "linear-gradient(90deg, #60a5fa, #f59e0b)",
                              }}
                            />
                          </div>
                          <span className="w-7 shrink-0 font-mono font-semibold text-ink">{Math.round(d.tempMax)}°</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Live Animated NOAA & Global Radar (Left) + Cloud Altitude Layers & Visibility (Right) */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <WeatherRadarMap
                    lat={lat}
                    lng={lng}
                    selectedTime={activeHour.time}
                    onPickLocation={(la, ln) => {
                      setLat(Number(la.toFixed(5)));
                      setLng(Number(ln.toFixed(5)));
                      setLabel(`${la.toFixed(3)}, ${ln.toFixed(3)}`);
                    }}
                  />
                </div>

                <div className="flex flex-col gap-4 lg:col-span-5">
                  <CloudLayersVisual
                    total={activeHour.cloudTotal}
                    low={activeHour.cloudLow}
                    mid={activeHour.cloudMid}
                    high={activeHour.cloudHigh}
                  />

                  <div className="card grid flex-1 grid-cols-2 gap-3 p-3.5 text-xs">
                    <div className="flex flex-col justify-between rounded-xl bg-bg p-3">
                      <div className="flex items-center gap-1.5 text-[11px] text-dim">
                        <Eye size={13} className="text-accent" /> Visibility
                      </div>
                      <div className="my-2 font-mono text-2xl font-semibold text-ink">
                        {(activeHour.visibilityM / 1000).toFixed(1)}
                        <span className="ml-1 text-xs font-normal text-dim">km</span>
                      </div>
                      <div className="text-[11px] text-dim">
                        {activeHour.visibilityM >= 15000
                          ? "Crystal clear air"
                          : activeHour.visibilityM >= 6000
                            ? "Light atmospheric haze"
                            : "Heavy haze / mist"}
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl bg-bg p-3">
                      <div className="flex items-center gap-1.5 text-[11px] text-dim">
                        <CloudRain size={13} className="text-[#7fb2e5]" /> Precipitation
                      </div>
                      <div className="my-2 font-mono text-2xl font-semibold text-ink">
                        {Math.round(activeHour.precipProb)}
                        <span className="ml-0.5 text-xs font-normal text-dim">%</span>
                      </div>
                      <div className="font-mono text-[11px] text-dim">
                        {activeHour.precipMm.toFixed(1)} mm/h · {activeDay ? `${activeDay.precipSum.toFixed(1)} mm day` : ""}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Pro Visual Telemetry Gauges (Wind Compass, UV Arc, Dew Point, Barometer) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <WindCompassGauge speed={activeHour.windKmh} gust={activeHour.gustKmh} dir={activeHour.windDir} />
                <UvArcGauge uv={activeHour.uv} />
                <DewPointVisual
                  temp={activeHour.temp}
                  dewPoint={activeHour.dewPoint}
                  humidity={activeHour.humidity}
                />
                <PressureDial hpa={activeHour.pressure} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
