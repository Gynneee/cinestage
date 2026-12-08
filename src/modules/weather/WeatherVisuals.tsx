import { useEffect, useRef } from "react";
import { compass } from "../sun/sun";
import type { HourlyWeather } from "../sun/weather";

export function isRainyHour(h: Pick<HourlyWeather, "weatherCode" | "precipProb" | "precipMm">): boolean {
  const rainCode = (h.weatherCode >= 51 && h.weatherCode <= 67) || (h.weatherCode >= 80 && h.weatherCode <= 99);
  return rainCode || h.precipMm >= 0.1 || h.precipProb >= 40;
}

/** Ambient falling rain & optional storm flash overlay for the Hero Banner when raining. */
export function HeroRainOverlay({
  precipProb,
  precipMm,
  weatherCode,
}: {
  precipProb: number;
  precipMm: number;
  weatherCode: number;
}) {
  const isStorm = weatherCode >= 95;
  const intensity =
    isStorm || precipMm >= 3 || precipProb >= 80
      ? "heavy"
      : precipMm >= 0.8 || precipProb >= 60
        ? "moderate"
        : "light";
  const count = intensity === "heavy" ? 36 : intensity === "moderate" ? 24 : 14;

  // Deterministic drop layout so React renders stay rock-steady without flicker
  const drops = Array.from({ length: count }, (_, i) => {
    const left = (i * 29 + 7) % 100;
    const delay = -((i * 0.17) % 1.4);
    const dur =
      intensity === "heavy"
        ? 0.58 + (i % 5) * 0.06
        : intensity === "moderate"
          ? 0.78 + (i % 5) * 0.08
          : 1.05 + (i % 4) * 0.1;
    const height = intensity === "heavy" ? 22 + (i % 3) * 6 : 14 + (i % 3) * 5;
    return { left, delay, dur, height };
  });

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {drops.map((d, idx) => (
        <span
          key={idx}
          className="rain-hero-streak absolute top-0 block w-[1.5px] rounded-full"
          style={
            {
              left: `${d.left}%`,
              height: `${d.height}px`,
              background: "linear-gradient(180deg, rgba(186,230,253,0) 0%, rgba(186,230,253,0.75) 100%)",
              "--rain-dur": `${d.dur.toFixed(2)}s`,
              "--rain-delay": `${d.delay.toFixed(2)}s`,
            } as React.CSSProperties
          }
        />
      ))}
      {isStorm && (
        <div
          className="storm-flash-overlay absolute inset-0"
          style={{
            background: "radial-gradient(circle at 75% 20%, rgba(254, 249, 195, 0.85), transparent 65%)",
          }}
        />
      )}
    </div>
  );
}

/** Multi-tone authored SVG weather icon (no emoji) matching Samsung / Windows Weather clarity. */
export function WeatherSceneIcon({ code, isNight = false, size = 48 }: { code: number; isNight?: boolean; size?: number }) {
  const isStorm = code >= 95;
  const isRain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
  const isSnow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const isFog = code === 45 || code === 48;
  const isOvercast = code === 3;
  const isPartly = code === 1 || code === 2;

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      {/* Sun or Moon */}
      {!isOvercast && !isRain && !isStorm && !isFog && (
        isNight ? (
          <g>
            <path
              d="M39 14a14 14 0 1 0 11 22.5A12 12 0 0 1 39 14Z"
              fill="#d8e6ff"
              stroke="#9bbdff"
              strokeWidth="1.5"
            />
            <circle cx="46" cy="18" r="1.4" fill="#fff" />
            <circle cx="51" cy="24" r="1" fill="#fff" opacity="0.7" />
          </g>
        ) : (
          <g>
            <circle cx={isPartly ? 26 : 32} cy={isPartly ? 24 : 32} r={isPartly ? 11 : 13} fill="#fbbf24" />
            <circle cx={isPartly ? 26 : 32} cy={isPartly ? 24 : 32} r={isPartly ? 15 : 18} fill="#fbbf24" opacity="0.22" />
          </g>
        )
      )}

      {/* Cloud body */}
      {(isPartly || isOvercast || isRain || isStorm || isSnow || isFog) && (
        <path
          d="M20 44h26a9 9 0 0 0 1.4-17.9A13 13 0 0 0 22.3 23 10.5 10.5 0 0 0 20 44Z"
          fill={isStorm ? "#6b7690" : isRain || isOvercast ? "#9aa7bd" : "#e6edf8"}
          fillOpacity={isPartly ? 0.94 : 0.9}
        />
      )}

      {/* Animated Rain streaks */}
      {(isRain || isStorm) && (
        <g stroke="#60a5fa" strokeWidth="2.4" strokeLinecap="round">
          <line className="rain-icon-drop" style={{ "--icon-delay": "0s" } as React.CSSProperties} x1="24" y1="47" x2="21" y2="55" />
          <line className="rain-icon-drop" style={{ "--icon-delay": "-0.32s" } as React.CSSProperties} x1="33" y1="47" x2="30" y2="55" />
          <line className="rain-icon-drop" style={{ "--icon-delay": "-0.64s" } as React.CSSProperties} x1="42" y1="47" x2="39" y2="55" />
        </g>
      )}

      {/* Lightning */}
      {isStorm && <polygon points="34,42 28,52 33,52 30,60 40,49 34.5,49" fill="#facc15" />}

      {/* Snow dots */}
      {isSnow && (
        <g fill="#e0f2fe">
          <circle cx="24" cy="51" r="2.2" />
          <circle cx="33" cy="54" r="2.2" />
          <circle cx="42" cy="51" r="2.2" />
        </g>
      )}

      {/* Fog lines */}
      {isFog && (
        <g stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" opacity="0.8">
          <line x1="16" y1="49" x2="48" y2="49" />
          <line x1="20" y1="55" x2="44" y2="55" />
        </g>
      )}
    </svg>
  );
}

/** Smooth 24-hour Temperature Curve + Animated Rain Probability Bars (Samsung / Windows Weather style). */
export function HourlyTempRainChart({
  hours,
  selectedTime,
  onSelectHour,
}: {
  hours: HourlyWeather[];
  selectedTime: string;
  onSelectHour: (h: HourlyWeather) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const stepX = 48;
  const padX = 26;

  // Smoothly scroll selected hour into view when changing days or clicking
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = hours.findIndex((h) => h.time === selectedTime);
    if (idx < 0) return;
    const targetX = padX + idx * stepX - el.clientWidth / 2;
    el.scrollTo({ left: Math.max(0, targetX), behavior: "smooth" });
  }, [selectedTime, hours.length]);

  if (!hours.length) return null;

  const temps = hours.map((h) => h.temp);
  const minT = Math.min(...temps) - 1.5;
  const maxT = Math.max(...temps) + 1.5;
  const spanT = Math.max(2, maxT - minT);

  const W = padX * 2 + Math.max(0, hours.length - 1) * stepX;
  const H = 192;
  const curveTop = 28;
  const curveBot = 94;
  const rainBase = 164;
  const rainMaxH = 32;

  const pts = hours.map((h, i) => ({
    x: padX + i * stepX,
    y: curveBot - ((h.temp - minT) / spanT) * (curveBot - curveTop),
    h,
  }));

  let lineD = `M ${pts[0].x} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const mx = (p0.x + p1.x) / 2;
    const my = (p0.y + p1.y) / 2;
    lineD += ` Q ${p0.x} ${p0.y.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  lineD += ` T ${last.x} ${last.y.toFixed(1)}`;
  const areaD = `${lineD} L ${last.x} ${curveBot + 10} L ${pts[0].x} ${curveBot + 10} Z`;

  return (
    <div ref={scrollRef} className="overflow-x-auto pb-1">
      <svg width={W} height={H} className="block select-none">
        <defs>
          <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <path d={areaD} fill="url(#tempAreaGrad)" />
        <path d={lineD} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />

        {pts.map(({ x, y, h }, idx) => {
          const active = h.time === selectedTime;
          const rainH = Math.max(h.precipProb > 0 ? 3 : 0, (h.precipProb / 100) * rainMaxH);
          const raining = isRainyHour(h);
          const heavy = h.precipProb >= 70 || h.precipMm >= 1.5 || h.weatherCode >= 63;
          const dropOffsets = heavy ? [-8, -2, 4, 9] : [-5, 3];
          const dropStartY = Math.min(curveBot + 6, rainBase - rainH - 32);

          return (
            <g key={h.time} onClick={() => onSelectHour(h)} className="cursor-pointer">
              <rect x={x - stepX / 2} y={0} width={stepX} height={H} fill="transparent" />

              {raining && !active && (
                <rect x={x - 19} y={8} width={38} height={H - 12} rx={9} fill="#60a5fa" opacity={heavy ? 0.08 : 0.04} />
              )}

              {active && (
                <rect
                  x={x - 20}
                  y={6}
                  width={40}
                  height={H - 10}
                  rx={10}
                  fill="var(--tint)"
                  stroke="var(--accent)"
                  strokeOpacity={0.5}
                />
              )}

              {raining && (
                <g stroke="#7dd3fc" strokeWidth={heavy ? 1.7 : 1.4} strokeLinecap="round">
                  {dropOffsets.map((dx, di) => (
                    <line
                      key={di}
                      className="rain-chart-drop"
                      x1={x + dx}
                      y1={dropStartY}
                      x2={x + dx - 1.5}
                      y2={dropStartY + (heavy ? 7 : 5)}
                      style={
                        {
                          "--drop-dur": `${(heavy ? 0.85 : 1.15) + (di % 2) * 0.2}s`,
                          "--drop-delay": `${-((idx * 0.19 + di * 0.31) % 1.2).toFixed(2)}s`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </g>
              )}

              <text
                x={x}
                y={y - 10}
                textAnchor="middle"
                fontSize={11}
                fontWeight={active ? 700 : 500}
                fill={active ? "var(--accent)" : "var(--ink)"}
                className="font-mono"
              >
                {Math.round(h.temp)}°
              </text>

              <circle
                cx={x}
                cy={y}
                r={active ? 5 : 3}
                fill={active ? "var(--accent)" : "var(--card)"}
                stroke="var(--accent)"
                strokeWidth={2}
              />

              <rect
                x={x - 7}
                y={rainBase - rainH}
                width={14}
                height={rainH}
                rx={3}
                fill={heavy ? "#38bdf8" : "#60a5fa"}
                opacity={raining ? 0.92 : 0.32}
              />
              {h.precipProb > 0 && (
                <text
                  x={x}
                  y={rainBase - rainH - 4}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={raining ? 600 : 400}
                  fill={raining ? "#7dd3fc" : "#7fb2e5"}
                  className="font-mono"
                >
                  {Math.round(h.precipProb)}%
                </text>
              )}

              <text
                x={x}
                y={H - 8}
                textAnchor="middle"
                fontSize={10}
                fontWeight={active ? 600 : 400}
                fill={active ? "var(--ink)" : "var(--dim)"}
                className="font-mono"
              >
                {h.time.slice(11, 16)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Rotating Wind Compass Dial (SVG) with sustained speed, gusts, and drone/stand safety ring. */
export function WindCompassGauge({ speed, gust, dir }: { speed: number; gust: number; dir: number }) {
  const maxW = Math.max(speed, gust);
  const ringColor = maxW >= 38 ? "var(--bad)" : maxW >= 22 ? "var(--warn)" : "var(--good)";
  const safety = maxW >= 38 ? "No drone · heavy wind" : maxW >= 22 ? "Sandbag light stands" : "Calm · drone safe";

  return (
    <div className="card flex flex-col items-center p-3.5 text-center">
      <div className="mb-1 flex w-full items-center justify-between text-[11px] font-medium text-dim">
        <span>Wind &amp; Gusts</span>
        <span className="font-mono text-ink">{compass(dir)} ({Math.round(dir)}°)</span>
      </div>
      <svg width={116} height={116} viewBox="0 0 120 120" className="my-1">
        <circle cx="60" cy="60" r="46" fill="var(--bg)" stroke="var(--line)" strokeWidth="2" />
        <circle cx="60" cy="60" r="46" fill="none" stroke={ringColor} strokeWidth="2.5" strokeDasharray="6 4" opacity="0.65" />
        <text x="60" y="10" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--dim)">N</text>
        <text x="112" y="63" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--dim)">E</text>
        <text x="60" y="117" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--dim)">S</text>
        <text x="8" y="63" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--dim)">W</text>
        <g transform={`rotate(${dir} 60 60)`}>
          <line x1="60" y1="22" x2="60" y2="94" stroke="var(--accent)" strokeWidth="2" opacity="0.45" />
          <polygon points="60,16 54,28 66,28" fill="var(--accent)" />
        </g>
        <circle cx="60" cy="60" r="22" fill="var(--card)" stroke="var(--line)" />
        <text x="60" y="58" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--ink)" className="font-mono">
          {Math.round(speed)}
        </text>
        <text x="60" y="70" textAnchor="middle" fontSize="8.5" fill="var(--dim)">km/h</text>
      </svg>
      <div className="font-mono text-[11px] text-dim">Peak gusts {Math.round(gust)} km/h</div>
      <div className="mt-1 text-[11px] font-medium" style={{ color: ringColor }}>
        {safety}
      </div>
    </div>
  );
}

/** Semicircular UV Index Arc Gauge (SVG). */
export function UvArcGauge({ uv }: { uv: number }) {
  const clamped = Math.max(0, Math.min(11, uv));
  const frac = clamped / 11;
  const angle = Math.PI * (1 - frac);
  const r = 44;
  const cx = 60,
    cy = 62;
  const nx = cx + r * Math.cos(angle);
  const ny = cy - r * Math.sin(angle);
  const level =
    uv >= 11 ? "Extreme" : uv >= 8 ? "Very high" : uv >= 6 ? "High" : uv >= 3 ? "Moderate" : "Low";
  const tip =
    uv >= 6 ? "Harsh overhead sun — bring diffuser/scrim" : uv >= 3 ? "Moderate glare — watch skin highlights" : "Gentle UV";

  return (
    <div className="card flex flex-col items-center p-3.5 text-center">
      <div className="mb-1 flex w-full items-center justify-between text-[11px] font-medium text-dim">
        <span>UV Index</span>
        <span className="font-medium text-ink">{level}</span>
      </div>
      <svg width={120} height={86} viewBox="0 0 120 86" className="my-1">
        <defs>
          <linearGradient id="uvGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#4ade80" />
            <stop offset="35%" stopColor="#facc15" />
            <stop offset="65%" stopColor="#fb923c" />
            <stop offset="100%" stopColor="#c084fc" />
          </linearGradient>
        </defs>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="url(#uvGrad)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r="6" fill="var(--ink)" stroke="var(--bg)" strokeWidth="2.5" />
        <text x={cx} y={cy - 6} textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--ink)" className="font-mono">
          {uv.toFixed(1)}
        </text>
        <text x={cx} y={cy + 10} textAnchor="middle" fontSize="9.5" fill="var(--dim)">
          0 – 11+ scale
        </text>
      </svg>
      <div className="mt-1 text-[11px] text-dim">{tip}</div>
    </div>
  );
}

/** Semicircular Analog Barometric Pressure Dial (SVG). */
export function PressureDial({ hpa }: { hpa: number }) {
  const frac = Math.max(0, Math.min(1, (hpa - 980) / 60));
  const angle = Math.PI * (1 - frac);
  const r = 44;
  const cx = 60,
    cy = 62;
  const nx = cx + r * Math.cos(angle);
  const ny = cy - r * Math.sin(angle);
  const status = hpa >= 1018 ? "High · Stable skies" : hpa <= 1006 ? "Low · Rain / front likely" : "Normal pressure";

  return (
    <div className="card flex flex-col items-center p-3.5 text-center">
      <div className="mb-1 flex w-full items-center justify-between text-[11px] font-medium text-dim">
        <span>Barometer</span>
        <span className="font-mono text-ink">hPa</span>
      </div>
      <svg width={120} height={86} viewBox="0 0 120 86" className="my-1">
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--fill2)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${nx.toFixed(1)} ${ny.toFixed(1)}`}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r="5.5" fill="var(--ink)" stroke="var(--bg)" strokeWidth="2.5" />
        <text x={cx} y={cy - 6} textAnchor="middle" fontSize="18" fontWeight="700" fill="var(--ink)" className="font-mono">
          {Math.round(hpa)}
        </text>
        <text x={cx - r + 4} y={cy + 15} textAnchor="start" fontSize="8.5" fill="var(--dim)">Low</text>
        <text x={cx + r - 4} y={cy + 15} textAnchor="end" fontSize="8.5" fill="var(--dim)">High</text>
      </svg>
      <div className="mt-1 text-[11px] text-dim">{status}</div>
    </div>
  );
}

/** Dew Point & Lens Fogging Spread Gauge. */
export function DewPointVisual({ temp, dewPoint, humidity }: { temp: number; dewPoint: number; humidity: number }) {
  const spread = temp - dewPoint;
  const risk = spread <= 2.5;
  const barPct = Math.max(0, Math.min(100, humidity));

  return (
    <div className="card flex flex-col justify-between p-3.5">
      <div className="flex items-center justify-between text-[11px] font-medium text-dim">
        <span>Humidity &amp; Dew Point</span>
        <span className="font-mono text-ink">{Math.round(humidity)}%</span>
      </div>

      <div className="my-2 space-y-2">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${barPct}%`,
              background: "linear-gradient(90deg, #60a5fa, #38bdf8)",
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-lg bg-bg p-1.5">
            <div className="text-[10px] text-dim">Dew point</div>
            <div className="font-mono text-sm font-semibold text-ink">{dewPoint.toFixed(1)}°C</div>
          </div>
          <div className="rounded-lg bg-bg p-1.5">
            <div className="text-[10px] text-dim">Temp spread</div>
            <div className="font-mono text-sm font-semibold text-ink">Δ{spread.toFixed(1)}°C</div>
          </div>
        </div>
      </div>

      <div className={`text-[11px] font-medium ${risk ? "text-warn" : "text-good"}`}>
        {risk ? "Condensation risk — keep lens warm/capped" : "Clear glass — low lens fog risk"}
      </div>
    </div>
  );
}

/** 3-Tier Cloud Altitude Cross-Section for Photographers (High / Mid / Low clouds). */
export function CloudLayersVisual({
  total,
  low,
  mid,
  high,
}: {
  total: number;
  low: number;
  mid: number;
  high: number;
}) {
  const layers = [
    {
      name: "High clouds (6+ km)",
      role: "Catches rich sunset reds & golds",
      val: high,
      color: "#f2ab84",
    },
    {
      name: "Mid clouds (2–6 km)",
      role: "Adds dramatic sky texture",
      val: mid,
      color: "#7fb2e5",
    },
    {
      name: "Low clouds (0–2 km)",
      role: "Softbox diffuser; blocks horizon sun",
      val: low,
      color: "#94a3b8",
    },
  ];

  return (
    <div className="card p-3.5">
      <div className="mb-3 flex items-center justify-between text-xs">
        <span className="font-semibold text-ink">Cloud Altitude Layers</span>
        <span className="chip font-mono">Total {Math.round(total)}%</span>
      </div>
      <div className="space-y-3">
        {layers.map((l) => (
          <div key={l.name}>
            <div className="mb-1 flex items-baseline justify-between text-xs">
              <span className="font-medium text-ink">{l.name}</span>
              <span className="font-mono text-xs font-semibold" style={{ color: l.color }}>
                {Math.round(l.val)}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${Math.min(100, l.val)}%`, background: l.color }}
              />
            </div>
            <div className="mt-0.5 text-[10px] text-dim">{l.role}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Animated Atmospheric Visibility Card with depth-of-field horizon ridges & drifting fog/haze bands. */
export function VisibilityVisualCard({ visibilityM }: { visibilityM: number }) {
  const km = visibilityM / 1000;
  const pct = Math.max(4, Math.min(100, (km / 24) * 100));
  const tier = km >= 15 ? "clear" : km >= 6 ? "haze" : "fog";
  const badge = tier === "clear" ? "Crystal clear" : tier === "haze" ? "Light haze" : "Dense fog";
  const tip =
    tier === "clear"
      ? "Crisp distant vistas & clean tele-lens contrast"
      : tier === "haze"
        ? "Atmospheric haze — great for layered backlight"
        : "Heavy mist — strong light beams & silhouettes";

  const farPeakOpacity = tier === "clear" ? 0.55 : tier === "haze" ? 0.3 : 0.1;
  const midPeakOpacity = tier === "clear" ? 0.78 : tier === "haze" ? 0.52 : 0.25;
  const fogOpacityA = tier === "clear" ? 0.08 : tier === "haze" ? 0.26 : 0.58;
  const fogOpacityB = tier === "clear" ? 0.05 : tier === "haze" ? 0.18 : 0.45;

  return (
    <div className="relative flex flex-col justify-between overflow-hidden rounded-xl border border-line/70 bg-bg p-3">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-20 opacity-45"
        style={{
          background:
            tier === "clear"
              ? "radial-gradient(ellipse at 70% 0%, rgba(242,171,132,0.22), transparent 72%)"
              : "radial-gradient(ellipse at 60% 0%, rgba(148,163,184,0.26), transparent 72%)",
        }}
      />

      <div className="relative z-10 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-dim">Visibility</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            tier === "clear"
              ? "bg-good/15 text-good"
              : tier === "haze"
                ? "bg-accent/15 text-accent"
                : "bg-fill2 text-ink"
          }`}
        >
          {badge}
        </span>
      </div>

      {/* Animated Horizon + Fog/Haze Depth Scene */}
      <div className="relative z-10 my-2 overflow-hidden rounded-lg border border-line/50 bg-card/60">
        <svg viewBox="0 0 220 74" className="block h-[74px] w-full" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="visFogGradA" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#cbd5e1" stopOpacity="0" />
              <stop offset="35%" stopColor="#cbd5e1" stopOpacity={fogOpacityA} />
              <stop offset="68%" stopColor="#e2e8f0" stopOpacity={fogOpacityA * 1.15} />
              <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="visFogGradB" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#94a3b8" stopOpacity="0" />
              <stop offset="50%" stopColor="#cbd5e1" stopOpacity={fogOpacityB} />
              <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
            </linearGradient>
          </defs>

          <line x1="0" y1="22" x2="220" y2="22" stroke="var(--line)" strokeDasharray="3 4" opacity="0.45" />
          <line x1="0" y1="44" x2="220" y2="44" stroke="var(--line)" strokeDasharray="3 4" opacity="0.35" />

          {/* Far mountain range (fades into haze/fog) */}
          <path
            d="M0 74 L0 42 L34 24 L68 38 L108 18 L148 36 L186 22 L220 34 L220 74 Z"
            fill="var(--dim)"
            opacity={farPeakOpacity}
          />

          {/* Drifting upper haze band */}
          <g className="fog-band-b">
            <rect x="-25" y="18" width="270" height="16" rx="8" fill="url(#visFogGradB)" />
          </g>

          {/* Midground ridge */}
          <path
            d="M0 74 L0 52 L44 38 L92 50 L138 35 L184 48 L220 40 L220 74 Z"
            fill="var(--fill2)"
            opacity={midPeakOpacity}
          />

          {/* Drifting midground fog/mist veil */}
          <g className="fog-band-a">
            <rect x="-25" y="34" width="270" height="22" rx="11" fill="url(#visFogGradA)" />
            {tier === "fog" && <rect x="-20" y="50" width="260" height="18" rx="9" fill="url(#visFogGradA)" />}
          </g>

          {/* Foreground ridge */}
          <path d="M0 74 L0 61 L55 54 L118 62 L175 53 L220 59 L220 74 Z" fill="var(--fill)" opacity="0.95" />
        </svg>

        <div className="absolute left-2.5 top-2 flex items-baseline gap-1">
          <span className="font-mono text-2xl font-semibold tracking-tight text-ink">{km.toFixed(1)}</span>
          <span className="text-xs text-dim">km</span>
        </div>
      </div>

      <div className="relative z-10 space-y-1.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-card">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${pct}%`,
              background:
                tier === "clear"
                  ? "linear-gradient(90deg, #8fd19e, #f2ab84)"
                  : tier === "haze"
                    ? "linear-gradient(90deg, #94a3b8, #f2ab84)"
                    : "#94a3b8",
            }}
          />
        </div>
        <div className="text-[11px] leading-snug text-dim">{tip}</div>
      </div>
    </div>
  );
}

/** Animated Precipitation Card with falling rain streaks & live rising water-wave gauge. */
export function PrecipitationVisualCard({
  precipProb,
  precipMm,
  daySum,
  weatherCode,
}: {
  precipProb: number;
  precipMm: number;
  daySum?: number;
  weatherCode: number;
}) {
  const raining = isRainyHour({ precipProb, precipMm, weatherCode });
  const isStorm = weatherCode >= 95;
  const heavy = isStorm || precipProb >= 75 || precipMm >= 2;
  const dropCount = raining ? (heavy ? 18 : 10) : 0;
  const waveFillPct = Math.max(12, Math.min(82, precipProb * 0.72 + Math.min(20, precipMm * 5)));

  const badge = isStorm
    ? "Storm"
    : precipProb >= 70 || precipMm >= 1.5
      ? "High chance"
      : raining
        ? "Showers"
        : "Dry";

  const tip = isStorm
    ? "Lightning & downpour — move gear indoors"
    : heavy
      ? "Bring rain covers, umbrellas & dry bags"
      : raining
        ? "Light showers possible — keep lens cloth handy"
        : "Dry window — safe for open lighting & gear";

  const drops = Array.from({ length: dropCount }, (_, i) => ({
    left: (i * 37 + 6) % 94,
    dur: heavy ? 0.68 + (i % 4) * 0.1 : 1.05 + (i % 4) * 0.14,
    delay: -((i * 0.21) % 1.3),
    h: heavy ? 15 + (i % 3) * 4 : 10 + (i % 3) * 3,
  }));

  return (
    <div className="relative flex flex-col justify-between overflow-hidden rounded-xl border border-line/70 bg-bg p-3">
      {dropCount > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {drops.map((d, idx) => (
            <span
              key={idx}
              className="precip-card-drop absolute top-0 block w-[1.5px] rounded-full"
              style={
                {
                  left: `${d.left}%`,
                  height: `${d.h}px`,
                  background: "linear-gradient(180deg, rgba(125,211,252,0) 0%, rgba(125,211,252,0.85) 100%)",
                  "--pdrop-dur": `${d.dur.toFixed(2)}s`,
                  "--pdrop-delay": `${d.delay.toFixed(2)}s`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div className="relative z-10 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-dim">Precipitation</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            isStorm
              ? "bg-bad/20 text-bad"
              : raining
                ? "bg-[#38bdf8]/20 text-[#7dd3fc]"
                : "bg-good/15 text-good"
          }`}
        >
          {badge}
        </span>
      </div>

      {/* Animated Wave & Readout Tank */}
      <div className="relative z-10 my-2 overflow-hidden rounded-lg border border-line/50 bg-card/60" style={{ height: 74 }}>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 transition-[height] duration-500 ease-out"
          style={{ height: `${raining ? waveFillPct : 14}%` }}
        >
          <div className="water-wave-track flex h-full w-[200%]">
            <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0 12 Q 25 2, 50 12 T 100 12 T 150 12 T 200 12 L 200 40 L 0 40 Z"
                fill={raining ? "#38bdf8" : "#64748b"}
                fillOpacity={raining ? 0.3 : 0.12}
              />
            </svg>
            <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="h-full w-1/2">
              <path
                d="M0 12 Q 25 2, 50 12 T 100 12 T 150 12 T 200 12 L 200 40 L 0 40 Z"
                fill={raining ? "#38bdf8" : "#64748b"}
                fillOpacity={raining ? 0.3 : 0.12}
              />
            </svg>
          </div>
        </div>

        <div className="relative z-10 flex h-full flex-col justify-between p-2.5">
          <div className="flex items-baseline gap-0.5">
            <span className="font-mono text-2xl font-semibold tracking-tight text-ink">
              {Math.round(precipProb)}
            </span>
            <span className="text-xs text-dim">%</span>
          </div>
          <div className="flex items-center justify-between font-mono text-[10px] text-dim">
            <span>{precipMm.toFixed(1)} mm/h</span>
            {daySum !== undefined && <span className="text-[#7dd3fc]">{daySum.toFixed(1)} mm day</span>}
          </div>
        </div>
      </div>

      <div className="relative z-10 text-[11px] leading-snug text-dim">{tip}</div>
    </div>
  );
}
