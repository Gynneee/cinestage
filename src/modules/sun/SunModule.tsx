import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import SunCalc from "suncalc";
import { BookmarkCheck, Building2, Clock, CloudSun, Map as MapIcon, Moon, Sun } from "lucide-react";
import { db } from "../../store/db";
import { toast } from "../../store/ui";
import { navigate } from "../../app/router";
import { onLiquidMove } from "../../lib/liquid";
import { LocationSearch } from "../../components/LocationSearch";
import {
  atLocal,
  compass,
  daylightKelvin,
  fmtTime,
  goldenWindows,
  moonPosition,
  phaseColor,
  phaseForAltitude,
  phaseLabel,
  shadowLength,
  sunPosition,
  sunSummary,
  sunTimes,
} from "./sun";
import { DayTimeline } from "./DayTimeline";
import { SunPathChart } from "./SunPathChart";
import { SunMap } from "./SunMap";
import { Sun3DView } from "./Sun3DView";
import type { Project } from "../../types";

const DEFAULT_LOC = { lat: -6.2088, lng: 106.8456, label: "Jakarta (default)" };

function kelvinToHex(k: number): string {
  if (k <= 2800) return "#ff9e58";
  if (k <= 3800) return "#ffbe82";
  if (k <= 5000) return "#ffe4c4";
  if (k <= 6000) return "#f7f9ff";
  return "#9bbdff";
}

function toValidDateStr(input?: string): string {
  if (input && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const d = new Date(`${input}T12:00:00`);
    if (!isNaN(d.getTime())) return input;
  }
  return new Date().toISOString().slice(0, 10);
}

export default function SunModule({ project }: { project: Project }) {
  const [lat, setLat] = useState(project.location?.lat ?? DEFAULT_LOC.lat);
  const [lng, setLng] = useState(project.location?.lng ?? DEFAULT_LOC.lng);
  const [label, setLabel] = useState(project.location?.label ?? DEFAULT_LOC.label);
  const [dateStr, setDateStr] = useState(() => toValidDateStr(project.date));
  const [minutes, setMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });
  const [subjectHeight, setSubjectHeight] = useState("1.75");
  const [stageMode, setStageMode] = useState<"3d" | "map">("3d");

  const safeDateStr = useMemo(() => toValidDateStr(dateStr), [dateStr]);

  useEffect(() => {
    if (project.location) {
      setLat(project.location.lat);
      setLng(project.location.lng);
      setLabel(project.location.label ?? `${project.location.lat.toFixed(3)}, ${project.location.lng.toFixed(3)}`);
    }
    if (project.date) setDateStr(toValidDateStr(project.date));
  }, [project.location?.lat, project.location?.lng, project.location?.label, project.date]);

  useEffect(() => {
    const req = sessionStorage.getItem("cinestage:sun-time");
    if (!req) return;
    sessionStorage.removeItem("cinestage:sun-time");
    const m = /^(\d{1,2}):(\d{2})$/.exec(req.trim());
    if (m) setMinutes(Number(m[1]) * 60 + Number(m[2]));
  }, []);

  const shots = useLiveQuery(
    () => db.shots.where("projectId").equals(project.id).sortBy("order"),
    [project.id],
  );

  const curDate = useMemo(() => {
    const d = new Date(`${safeDateStr}T00:00:00`);
    d.setMinutes(minutes);
    return d;
  }, [safeDateStr, minutes]);

  const sun = useMemo(() => sunPosition(curDate, lat, lng), [curDate, lat, lng]);
  const moon = useMemo(() => moonPosition(curDate, lat, lng), [curDate, lat, lng]);
  const times = useMemo(() => sunTimes(curDate, lat, lng), [curDate, lat, lng]);
  const moonTimes = useMemo(() => SunCalc.getMoonTimes(curDate, lat, lng), [curDate, lat, lng]);
  const windows14 = useMemo(() => goldenWindows(new Date(`${safeDateStr}T12:00:00`), 14, lat, lng), [safeDateStr, lat, lng]);

  const phase = phaseForAltitude(sun.altitude);
  const kelvin = Math.round(daylightKelvin(sun.altitude));
  const hNum = parseFloat(subjectHeight) || 1.75;
  const shadLen = shadowLength(hNum, sun.altitude);
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");

  const saveToProject = async () => {
    await db.projects.update(project.id, {
      location: { lat, lng, label },
      date: safeDateStr,
      updatedAt: Date.now(),
    });
    toast("Saved as project location & date", "good");
  };

  const jumpToDate = (d?: Date) => {
    if (!d) return;
    setMinutes(d.getHours() * 60 + d.getMinutes());
  };

  const plannedShots = (shots ?? []).filter((s) => s.plannedTime);

  return (
    <div className="flex h-full flex-col bg-bg">
      {/* Clean focused toolbar */}
      <header className="relative z-[500] flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <LocationSearch
          onSelect={(loc) => {
            setLat(loc.lat);
            setLng(loc.lng);
            setLabel(loc.label);
          }}
        />

        <input
          className="input h-7 w-36 text-xs"
          type="date"
          value={dateStr}
          onChange={(e) => setDateStr(e.target.value)}
          aria-label="Date"
        />

        <input
          className="input h-7 w-24 font-mono text-xs"
          type="time"
          value={`${hh}:${mm}`}
          onChange={(e) => {
            const [h, m] = e.target.value.split(":").map(Number);
            if (Number.isFinite(h) && Number.isFinite(m)) setMinutes(h * 60 + m);
          }}
          aria-label="Time"
        />

        <button
          className="btn btn-sm"
          onClick={() => {
            const now = new Date();
            setDateStr(now.toISOString().slice(0, 10));
            setMinutes(now.getHours() * 60 + now.getMinutes());
          }}
        >
          <Clock size={13} /> Now
        </button>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            className="btn btn-sm"
            onPointerMove={onLiquidMove}
            onClick={() => {
              sessionStorage.setItem("cinestage:weather-loc", JSON.stringify({ lat, lng, label, dateStr: safeDateStr }));
              navigate({ projectId: project.id, module: "weather" });
            }}
            title="Open Weather & Radar for this location"
          >
            <CloudSun size={14} className="text-accent" /> Weather
          </button>
          <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={saveToProject}>
            <BookmarkCheck size={14} /> Save to project
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="w-full space-y-4 p-4">
          {/* Location subtitle + Stage view switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold tracking-tight text-ink">{label}</h1>
              <p className="font-mono text-[11px] text-dim">
                {lat.toFixed(4)}, {lng.toFixed(4)} · {safeDateStr} at {hh}:{mm}
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-line bg-panel p-1 text-xs">
              {(
                [
                  ["3d", Building2, "3D Shadows"],
                  ["map", MapIcon, "2D Map"],
                ] as const
              ).map(([id, Icon, lbl]) => (
                <button
                  key={id}
                  onClick={() => setStageMode(id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    stageMode === id ? "bg-tint text-accent" : "text-dim hover:text-ink"
                  }`}
                >
                  <Icon size={13} /> {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Main 2-column hero: Focused visual stage (left) + Live light & windows panel (right) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8">
              {stageMode === "3d" ? (
                <Sun3DView
                  lat={lat}
                  lng={lng}
                  dateStr={safeDateStr}
                  minutes={minutes}
                  subjectHeight={hNum}
                  onChangeMinutes={setMinutes}
                />
              ) : (
                <SunMap
                  lat={lat}
                  lng={lng}
                  dateStr={safeDateStr}
                  minutes={minutes}
                  heightClass="h-[395px]"
                  onPickLocation={(la, ln) => {
                    setLat(Number(la.toFixed(5)));
                    setLng(Number(ln.toFixed(5)));
                    setLabel(`${la.toFixed(3)}, ${ln.toFixed(3)}`);
                  }}
                />
              )}
            </div>

            {/* Right: Crisp Live Light Readout + Clickable Windows */}
            <div className="flex flex-col gap-3 lg:col-span-4">
              <div className="card space-y-3 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Sun size={15} className="text-accent" /> {hh}:{mm}
                  </span>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-bg"
                    style={{ background: phaseColor[phase] }}
                  >
                    {phaseLabel[phase]}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-bg p-2.5">
                    <div className="text-[10px] uppercase text-dim">Sun Altitude</div>
                    <div className="mt-0.5 font-mono text-base font-semibold text-ink">{sun.altitude.toFixed(1)}°</div>
                  </div>
                  <div className="rounded-lg bg-bg p-2.5">
                    <div className="text-[10px] uppercase text-dim">Azimuth</div>
                    <div className="mt-0.5 font-mono text-base font-semibold text-ink">
                      {sun.azimuth.toFixed(0)}° <span className="text-xs text-accent">{compass(sun.azimuth)}</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-bg p-2.5">
                    <div className="text-[10px] uppercase text-dim">White Balance</div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-ink">
                      <span
                        className="inline-block h-3 w-3 rounded-full border border-line"
                        style={{ background: kelvinToHex(kelvin) }}
                      />
                      ~{kelvin}K
                    </div>
                  </div>
                  <div className="rounded-lg bg-bg p-2.5">
                    <div className="text-[10px] uppercase text-dim">Moon</div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-xs font-semibold text-ink">
                      <Moon size={12} className="text-[#89a7e0]" />
                      {Math.round(moon.fraction * 100)}% ({moon.altitude.toFixed(0)}°)
                    </div>
                  </div>
                </div>

                {/* Shadow length calculator */}
                <div className="rounded-lg bg-bg p-2.5 text-xs">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[10px] uppercase text-dim">Subject shadow</span>
                    <label className="flex items-center gap-1 text-[11px] text-dim">
                      <span>Height (m)</span>
                      <input
                        className="w-14 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs text-ink outline-none"
                        value={subjectHeight}
                        onChange={(e) => setSubjectHeight(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="font-mono text-sm font-semibold text-ink">
                    {Number.isFinite(shadLen)
                      ? `${shadLen.toFixed(2)} m → ${compass((sun.azimuth + 180) % 360)}`
                      : "No direct shadow (sun down)"}
                  </div>
                </div>
              </div>

              {/* Clickable Today's Light Windows */}
              <div className="card flex-1 p-3.5 text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-ink">Jump to light window</span>
                  <span className="text-[10px] text-dim">Click to scrub</span>
                </div>
                <div className="space-y-1">
                  {[
                    { k: "Blue hour AM", v: `${fmtTime(times.dawn)} – ${fmtTime(times.blueHourMorningEnd)}`, d: times.dawn },
                    { k: "Sunrise", v: fmtTime(times.sunrise), d: times.sunrise },
                    {
                      k: "Golden hour AM",
                      v: `${fmtTime(times.blueHourMorningEnd)} – ${fmtTime(times.goldenHourMorningEnd)}`,
                      d: times.sunrise,
                    },
                    { k: "Solar noon", v: fmtTime(times.solarNoon), d: times.solarNoon },
                    {
                      k: "Golden hour PM",
                      v: `${fmtTime(times.goldenHourEveningStart)} – ${fmtTime(times.blueHourEveningStart)}`,
                      d: times.goldenHourEveningStart,
                    },
                    { k: "Sunset", v: fmtTime(times.sunset), d: times.sunset },
                    { k: "Blue hour PM", v: `${fmtTime(times.blueHourEveningStart)} – ${fmtTime(times.dusk)}`, d: times.blueHourEveningStart },
                    { k: "Moonrise / set", v: `${fmtTime(moonTimes.rise)} / ${fmtTime(moonTimes.set)}`, d: moonTimes.rise },
                  ].map((row) => (
                    <button
                      key={row.k}
                      onClick={() => jumpToDate(row.d)}
                      disabled={!row.d}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left transition-colors hover:bg-fill disabled:pointer-events-none disabled:opacity-50"
                    >
                      <span className="text-dim">{row.k}</span>
                      <span className="font-mono font-medium text-ink">{row.v}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 24h Light Timeline Scrubber */}
          <DayTimeline
            dateStr={safeDateStr}
            minutes={minutes}
            onChangeMinutes={setMinutes}
            lat={lat}
            lng={lng}
          />

          {/* Bottom 3-column bento: Sky Dome + Scheduled Shots + 14-Day Golden Hour */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
            <div className="xl:col-span-4">
              <SunPathChart dateStr={safeDateStr} minutes={minutes} lat={lat} lng={lng} />
            </div>

            <div className="card p-3.5 xl:col-span-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">Project shots on timeline</span>
                <span className="text-dim">{plannedShots.length} scheduled</span>
              </div>
              {plannedShots.length === 0 ? (
                <p className="py-5 text-center text-xs text-dim">
                  Set a <strong>Planned time</strong> on shots in your Shot list to inspect their exact sun angle here.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {plannedShots.map((sh) => {
                    const dt = atLocal(sh.plannedDate ?? safeDateStr, sh.plannedTime!);
                    const sum = dt ? sunSummary(dt, sh.location?.lat ?? lat, sh.location?.lng ?? lng) : undefined;
                    const warn =
                      sum && sum.pos.altitude < 0
                        ? { text: "Sun down", cls: "text-bad bg-bad/15" }
                        : sum && sum.phase === "golden"
                          ? { text: "Golden hour ✓", cls: "text-accent bg-tint" }
                          : sum && sum.pos.altitude > 55
                            ? { text: "Harsh midday", cls: "text-warn bg-warn/15" }
                            : sum
                              ? { text: phaseLabel[sum.phase], cls: "text-dim bg-fill" }
                              : null;
                    return (
                      <button
                        key={sh.id}
                        onClick={() => {
                          if (dt) setMinutes(dt.getHours() * 60 + dt.getMinutes());
                        }}
                        className="flex w-full items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-2 text-left text-xs transition-colors hover:border-fill2"
                      >
                        <span className="font-mono font-semibold text-accent">{sh.plannedTime}</span>
                        <span className="font-mono text-dim">#{sh.number}</span>
                        <span className="flex-1 truncate font-medium text-ink">{sh.title || "Untitled"}</span>
                        {sum && <span className="hidden font-mono text-[11px] text-dim sm:inline">{sum.text}</span>}
                        {warn && <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${warn.cls}`}>{warn.text}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card p-3.5 lg:col-span-2 xl:col-span-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">14-day golden hour planner</span>
                <span className="text-dim">Click a date to inspect</span>
              </div>
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-[10px] uppercase text-dim">
                      <th className="py-1">Date</th>
                      <th className="py-1">Morning golden</th>
                      <th className="py-1">Evening golden</th>
                    </tr>
                  </thead>
                  <tbody>
                    {windows14.map((w) => {
                      const ds = w.date.toISOString().slice(0, 10);
                      return (
                        <tr
                          key={ds}
                          onClick={() => setDateStr(ds)}
                          className={`cursor-pointer border-b border-line/40 hover:bg-fill/40 ${
                            ds === safeDateStr ? "bg-tint text-accent" : ""
                          }`}
                        >
                          <td className="py-1 font-mono">{ds}</td>
                          <td className="py-1 font-mono">
                            {w.morning ? `${fmtTime(w.morning[0])} – ${fmtTime(w.morning[1])}` : "—"}
                          </td>
                          <td className="py-1 font-mono">
                            {w.evening ? `${fmtTime(w.evening[0])} – ${fmtTime(w.evening[1])}` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
