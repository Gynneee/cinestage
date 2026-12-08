import { useMemo, useRef } from "react";
import { fmtTime, phaseColor, phaseForAltitude, sunPosition, sunTimes } from "./sun";

export function DayTimeline({
  dateStr,
  minutes,
  onChangeMinutes,
  lat,
  lng,
}: {
  dateStr: string;
  minutes: number;
  onChangeMinutes: (m: number) => void;
  lat: number;
  lng: number;
}) {
  const barRef = useRef<HTMLDivElement>(null);

  const { samples, maxAlt, minAlt, times } = useMemo(() => {
    const base = new Date(`${dateStr}T00:00:00`);
    const pts: { m: number; alt: number; color: string }[] = [];
    let mx = 10,
      mn = -10;
    for (let m = 0; m <= 1440; m += 10) {
      const d = new Date(base.getTime() + m * 60000);
      const p = sunPosition(d, lat, lng);
      if (p.altitude > mx) mx = p.altitude;
      if (p.altitude < mn) mn = p.altitude;
      pts.push({ m, alt: p.altitude, color: phaseColor[phaseForAltitude(p.altitude)] });
    }
    return { samples: pts, maxAlt: Math.max(mx, 20), minAlt: Math.min(mn, -20), times: sunTimes(base, lat, lng) };
  }, [dateStr, lat, lng]);

  const updateFromClientX = (clientX: number) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onChangeMinutes(Math.round(frac * 1439));
  };

  const w = 1000,
    h = 76;
  const yForAlt = (alt: number) => {
    const norm = (alt - minAlt) / (maxAlt - minAlt || 1);
    return h - 8 - norm * (h - 16);
  };
  const horizonY = yForAlt(0);
  const pathD = samples
    .map((s, i) => `${i === 0 ? "M" : "L"}${((s.m / 1440) * w).toFixed(1)},${yForAlt(s.alt).toFixed(1)}`)
    .join(" ");

  const curX = (minutes / 1440) * 100;
  const curDate = new Date(`${dateStr}T00:00:00`);
  curDate.setMinutes(minutes);
  const curPos = sunPosition(curDate, lat, lng);

  const todayStr = new Date().toISOString().slice(0, 10);
  const nowMin = dateStr === todayStr ? new Date().getHours() * 60 + new Date().getMinutes() : null;

  const markers: { label: string; d?: Date }[] = [
    { label: "Sunrise", d: times.sunrise },
    { label: "Noon", d: times.solarNoon },
    { label: "Golden", d: times.goldenHourEveningStart },
    { label: "Sunset", d: times.sunset },
  ];

  return (
    <div className="card p-3">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-medium text-ink">24-hour light timeline</span>
        <span className="text-dim">Drag to scrub time</span>
      </div>

      <div
        ref={barRef}
        className="relative cursor-ew-resize select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromClientX(e.clientX);
        }}
      >
        {/* Altitude curve */}
        <svg viewBox={`0 0 ${w} ${h}`} className="block h-[76px] w-full overflow-visible">
          <line x1={0} x2={w} y1={horizonY} y2={horizonY} stroke="var(--line)" strokeDasharray="4 4" />
          <path d={pathD} fill="none" stroke="var(--accent)" strokeWidth={2} />
          <circle
            cx={(minutes / 1440) * w}
            cy={yForAlt(curPos.altitude)}
            r={5}
            fill="var(--accent)"
            stroke="var(--bg)"
            strokeWidth={2}
          />
        </svg>

        {/* Phase colour strip */}
        <div className="flex h-4 w-full overflow-hidden rounded-md border border-line">
          {samples.slice(0, -1).map((s, i) => (
            <div key={i} className="h-full flex-1" style={{ background: s.color }} />
          ))}
        </div>

        {/* Now marker */}
        {nowMin !== null && (
          <div
            className="pointer-events-none absolute bottom-0 top-0 w-px bg-good/80"
            style={{ left: `${(nowMin / 1440) * 100}%` }}
            title="Current time"
          />
        )}

        {/* Scrubber handle */}
        <div
          className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-ink"
          style={{ left: `${curX}%` }}
        />
      </div>

      {/* Hour ticks */}
      <div className="mt-1 flex justify-between font-mono text-[10px] text-dim">
        {["00:00", "03:00", "06:00", "09:00", "12:00", "15:00", "18:00", "21:00", "24:00"].map((hLbl) => (
          <span key={hLbl}>{hLbl}</span>
        ))}
      </div>

      {/* Key time pills */}
      <div className="mt-2 flex flex-wrap gap-2">
        {markers.map(
          (mk) =>
            mk.d && (
              <button
                key={mk.label}
                className="chip hover:bg-fill2 hover:text-ink"
                onClick={() => onChangeMinutes(mk.d!.getHours() * 60 + mk.d!.getMinutes())}
              >
                {mk.label}: <strong className="font-mono text-ink">{fmtTime(mk.d)}</strong>
              </button>
            ),
        )}
      </div>
    </div>
  );
}
