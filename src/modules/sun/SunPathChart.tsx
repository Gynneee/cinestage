import { useMemo } from "react";
import { moonPosition, sunPosition } from "./sun";

export function SunPathChart({
  dateStr,
  minutes,
  lat,
  lng,
  showMoon = true,
}: {
  dateStr: string;
  minutes: number;
  lat: number;
  lng: number;
  showMoon?: boolean;
}) {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const R = 112;

  const project = (alt: number, az: number) => {
    const r = Math.max(0, (90 - alt) / 90) * R;
    const rad = ((az - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const;
  };

  const makeArc = (dStr: string) => {
    const base = new Date(`${dStr}T00:00:00`);
    const segs: string[] = [];
    let drawing = false;
    for (let m = 0; m <= 1440; m += 10) {
      const p = sunPosition(new Date(base.getTime() + m * 60000), lat, lng);
      if (p.altitude >= 0) {
        const [x, y] = project(p.altitude, p.azimuth);
        segs.push(`${drawing ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
        drawing = true;
      } else {
        drawing = false;
      }
    }
    return segs.join(" ");
  };

  const { todayArc, juneArc, decArc, hourDots } = useMemo(() => {
    const year = new Date(`${dateStr}T00:00:00`).getFullYear() || new Date().getFullYear();
    const base = new Date(`${dateStr}T00:00:00`);
    const dots: { h: number; x: number; y: number }[] = [];
    for (let h = 0; h < 24; h += 2) {
      const p = sunPosition(new Date(base.getTime() + h * 3600000), lat, lng);
      if (p.altitude >= 0) {
        const [x, y] = project(p.altitude, p.azimuth);
        dots.push({ h, x, y });
      }
    }
    return {
      todayArc: makeArc(dateStr),
      juneArc: makeArc(`${year}-06-21`),
      decArc: makeArc(`${year}-12-21`),
      hourDots: dots,
    };
  }, [dateStr, lat, lng]);

  const curDate = new Date(`${dateStr}T00:00:00`);
  curDate.setMinutes(minutes);
  const sun = sunPosition(curDate, lat, lng);
  const moon = moonPosition(curDate, lat, lng);
  const [sx, sy] = project(Math.max(0, sun.altitude), sun.azimuth);
  const [mx, my] = project(Math.max(0, moon.altitude), moon.azimuth);

  return (
    <div className="card flex h-full flex-col items-center justify-between p-3.5">
      <div className="mb-1 flex w-full items-center justify-between text-xs">
        <span className="font-semibold text-ink">Sky Dome · Polar Sun Path</span>
        <span className="text-[11px] text-dim">Solstices dashed</span>
      </div>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-[250px] w-[250px]">
        {/* Horizon & altitude rings (30°, 60°) */}
        <circle cx={cx} cy={cy} r={R} fill="var(--bg)" stroke="var(--line)" />
        <circle cx={cx} cy={cy} r={(R * 2) / 3} fill="none" stroke="var(--line)" strokeDasharray="3 3" />
        <circle cx={cx} cy={cy} r={R / 3} fill="none" stroke="var(--line)" strokeDasharray="3 3" />
        <line x1={cx - R} x2={cx + R} y1={cy} y2={cy} stroke="var(--line)" />
        <line x1={cx} x2={cx} y1={cy - R} y2={cy + R} stroke="var(--line)" />

        {/* Cardinal labels */}
        <text x={cx} y={cy - R - 7} textAnchor="middle" fill="var(--dim)" fontSize={11} fontWeight={600}>
          N
        </text>
        <text x={cx + R + 10} y={cy + 4} textAnchor="middle" fill="var(--dim)" fontSize={11} fontWeight={600}>
          E
        </text>
        <text x={cx} y={cy + R + 15} textAnchor="middle" fill="var(--dim)" fontSize={11} fontWeight={600}>
          S
        </text>
        <text x={cx - R - 10} y={cy + 4} textAnchor="middle" fill="var(--dim)" fontSize={11} fontWeight={600}>
          W
        </text>

        {/* Solstice arcs */}
        {juneArc && <path d={juneArc} fill="none" stroke="var(--dim)" strokeOpacity={0.35} strokeDasharray="4 3" />}
        {decArc && <path d={decArc} fill="none" stroke="var(--dim)" strokeOpacity={0.35} strokeDasharray="2 3" />}

        {/* Today's arc */}
        {todayArc && <path d={todayArc} fill="none" stroke="var(--accent)" strokeWidth={2.5} />}

        {/* Hour ticks */}
        {hourDots.map((d) => (
          <g key={d.h}>
            <circle cx={d.x} cy={d.y} r={2.5} fill="var(--ink)" />
            <text x={d.x + 5} y={d.y - 4} fill="var(--dim)" fontSize={9}>
              {d.h}
            </text>
          </g>
        ))}

        {/* Moon */}
        {showMoon && moon.altitude >= 0 && (
          <circle cx={mx} cy={my} r={5} fill="#89a7e0" stroke="var(--bg)" strokeWidth={1.5} />
        )}

        {/* Current sun */}
        <line x1={cx} y1={cy} x2={sx} y2={sy} stroke="var(--accent)" strokeOpacity={0.4} strokeWidth={1.5} />
        <circle
          cx={sx}
          cy={sy}
          r={7}
          fill={sun.altitude >= 0 ? "var(--accent)" : "var(--dim)"}
          stroke="var(--bg)"
          strokeWidth={2}
        />
      </svg>
    </div>
  );
}
