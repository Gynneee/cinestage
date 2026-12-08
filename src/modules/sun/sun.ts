import SunCalc from "suncalc";

const DEG = 180 / Math.PI;

// Golden hour: sun between -4° and +6°. Blue hour: -6° to -4° (common photographer convention).
SunCalc.addTime(-4, "blueHourEnd", "blueHourStart");

export type LightPhase = "night" | "astro" | "nautical" | "blue" | "golden" | "day";

export interface SunPos {
  altitude: number; // degrees above horizon
  azimuth: number; // compass bearing, 0 = N, 90 = E
}

export function sunPosition(date: Date, lat: number, lng: number): SunPos {
  const p = SunCalc.getPosition(date, lat, lng);
  return { altitude: p.altitude * DEG, azimuth: (p.azimuth * DEG + 180 + 360) % 360 };
}

export function moonPosition(date: Date, lat: number, lng: number): SunPos & { fraction: number; phase: number } {
  const p = SunCalc.getMoonPosition(date, lat, lng);
  const i = SunCalc.getMoonIllumination(date);
  return {
    altitude: p.altitude * DEG,
    azimuth: (p.azimuth * DEG + 180 + 360) % 360,
    fraction: i.fraction,
    phase: i.phase,
  };
}

export interface SunTimes {
  nightEnd?: Date;
  nauticalDawn?: Date;
  dawn?: Date; // civil dawn, -6°
  blueHourMorningEnd?: Date; // -4°
  sunrise?: Date;
  goldenHourMorningEnd?: Date; // +6°
  solarNoon?: Date;
  goldenHourEveningStart?: Date; // +6°
  sunset?: Date;
  blueHourEveningStart?: Date; // -4°
  dusk?: Date; // civil dusk -6°
  nauticalDusk?: Date;
  night?: Date;
}

const valid = (d: Date | undefined) => (d && !isNaN(d.getTime()) ? d : undefined);

/** Times for the calendar day containing `date` (device time zone). */
export function sunTimes(date: Date, lat: number, lng: number): SunTimes {
  const noon = new Date(date);
  noon.setHours(12, 0, 0, 0);
  const t = SunCalc.getTimes(noon, lat, lng) as unknown as Record<string, Date>;
  return {
    nightEnd: valid(t.nightEnd),
    nauticalDawn: valid(t.nauticalDawn),
    dawn: valid(t.dawn),
    blueHourMorningEnd: valid(t.blueHourEnd),
    sunrise: valid(t.sunrise),
    goldenHourMorningEnd: valid(t.goldenHourEnd),
    solarNoon: valid(t.solarNoon),
    goldenHourEveningStart: valid(t.goldenHour),
    sunset: valid(t.sunset),
    blueHourEveningStart: valid(t.blueHourStart),
    dusk: valid(t.dusk),
    nauticalDusk: valid(t.nauticalDusk),
    night: valid(t.night),
  };
}

export function phaseForAltitude(alt: number): LightPhase {
  if (alt >= 6) return "day";
  if (alt >= -4) return "golden";
  if (alt >= -6) return "blue";
  if (alt >= -12) return "nautical";
  if (alt >= -18) return "astro";
  return "night";
}

export const phaseLabel: Record<LightPhase, string> = {
  day: "Daylight",
  golden: "Golden hour",
  blue: "Blue hour",
  nautical: "Nautical twilight",
  astro: "Astronomical twilight",
  night: "Night",
};

export const phaseColor: Record<LightPhase, string> = {
  day: "#7fb2e5",
  golden: "#f2ab84",
  blue: "#5a6fd6",
  nautical: "#33407a",
  astro: "#232a4d",
  night: "#14172a",
};

/** Rough correlated colour temperature of direct sun + sky by elevation (rule of thumb). */
export function daylightKelvin(alt: number): number {
  if (alt <= -4) return 9000; // blue hour skylight
  if (alt <= 0) return 2400 + (alt + 4) * 50; // ~2200–2400 near horizon
  if (alt <= 6) return 2600 + alt * 250; // 2600–4100 golden hour
  if (alt <= 20) return 4100 + (alt - 6) * 85; // up to ~5300
  return Math.min(5700, 5300 + (alt - 20) * 15);
}

/** Shadow length for an object of `height` at given sun altitude (Infinity when sun is down). */
export function shadowLength(height: number, alt: number): number {
  if (alt <= 0.2) return Infinity;
  return height / Math.tan(alt / DEG);
}

export const compass = (az: number) =>
  ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][
    Math.round(az / 22.5) % 16
  ];

export const fmtTime = (d?: Date) =>
  d ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "—";

/** Combine "YYYY-MM-DD" + "HH:MM" into a local Date. */
export function atLocal(dateStr: string | undefined, time: string): Date | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return undefined;
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  if (isNaN(d.getTime())) return undefined;
  d.setHours(+m[1], +m[2], 0, 0);
  return d;
}

export interface SunSummary {
  pos: SunPos;
  phase: LightPhase;
  kelvin: number;
  text: string;
}

export function sunSummary(date: Date, lat: number, lng: number): SunSummary {
  const pos = sunPosition(date, lat, lng);
  const phase = phaseForAltitude(pos.altitude);
  return {
    pos,
    phase,
    kelvin: daylightKelvin(pos.altitude),
    text: `${pos.altitude.toFixed(0)}° alt · ${pos.azimuth.toFixed(0)}° ${compass(pos.azimuth)}`,
  };
}

/** Golden-hour windows for the next `days` days starting at `from`. */
export function goldenWindows(from: Date, days: number, lat: number, lng: number) {
  const out: { date: Date; morning?: [Date, Date]; evening?: [Date, Date] }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    const t = sunTimes(d, lat, lng);
    out.push({
      date: d,
      morning: t.blueHourMorningEnd && t.goldenHourMorningEnd ? [t.blueHourMorningEnd, t.goldenHourMorningEnd] : undefined,
      evening:
        t.goldenHourEveningStart && t.blueHourEveningStart ? [t.goldenHourEveningStart, t.blueHourEveningStart] : undefined,
    });
  }
  return out;
}
