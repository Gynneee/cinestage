import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Aperture, CalendarDays, MapPin, Palette, Plus, Upload } from "lucide-react";
import { db, uid } from "../store/db";
import { navigate } from "./router";
import { importProject } from "../lib/projectIO";
import { onLiquidMove } from "../lib/liquid";
import { ThemePickerModal } from "../components/ThemePicker";
import type { Project } from "../types";

export function Home() {
  const projects = useLiveQuery(() => db.projects.orderBy("updatedAt").reverse().toArray(), []);
  const counts = useLiveQuery(async () => {
    const shots = await db.shots.toArray();
    const m: Record<string, { total: number; done: number }> = {};
    for (const s of shots) {
      m[s.projectId] ??= { total: 0, done: 0 };
      m[s.projectId].total++;
      if (s.status === "shot") m[s.projectId].done++;
    }
    return m;
  }, []);
  const [name, setName] = useState("");
  const [themeOpen, setThemeOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const create = async () => {
    const now = Date.now();
    const p: Project = {
      id: uid(),
      name: name.trim() || "Untitled shoot",
      notes: "",
      createdAt: now,
      updatedAt: now,
      date: new Date(now + 7 * 86400000).toISOString().slice(0, 10),
    };
    await db.projects.add(p);
    setName("");
    navigate({ projectId: p.id, module: "shots" });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="mb-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-tint">
              <Aperture className="text-accent" size={22} />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">CineStage</h1>
              <p className="text-dim">Plan, light, scout and cull your shoots in one place.</p>
            </div>
          </div>
          <button className="btn" onPointerMove={onLiquidMove} onClick={() => setThemeOpen(true)}>
            <Palette size={15} /> Theme &amp; Font
          </button>
        </header>

        <div className="card mb-8 flex flex-wrap items-center gap-2 p-3">
          <input
            className="input h-9 min-w-[240px] flex-1"
            placeholder="New shoot name, e.g. Golden hour portraits"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
          />
          <button className="btn btn-primary h-9" onPointerMove={onLiquidMove} onClick={create}>
            <Plus size={15} /> New project
          </button>
          <button className="btn h-9" onPointerMove={onLiquidMove} onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                const id = await importProject(f);
                if (id) navigate({ projectId: id });
              }
            }}
          />
        </div>

        {projects && projects.length === 0 && (
          <div className="rounded-xl border border-dashed border-line p-10 text-center text-dim">
            No projects yet. Create one for your next shoot. Everything is stored locally in this browser.
          </div>
        )}

        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
          {projects?.map((p, idx) => {
            const c = counts?.[p.id];
            const pct = c && c.total ? Math.round((c.done / c.total) * 100) : 0;
            const delay = Math.min(idx, 6) * 35;
            return (
              <button
                key={p.id}
                onClick={() => navigate({ projectId: p.id })}
                style={{ animationDelay: `${delay}ms` }}
                className="card card-interactive anim-enter group p-4 text-left"
              >
                <div className="mb-2 truncate text-[15px] font-semibold transition-colors group-hover:text-accent">
                  {p.name}
                </div>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {p.date && (
                    <span className="chip">
                      <CalendarDays size={11} /> {p.date}
                    </span>
                  )}
                  {p.location && (
                    <span className="chip">
                      <MapPin size={11} />{" "}
                      {p.location.label ?? `${p.location.lat.toFixed(2)}, ${p.location.lng.toFixed(2)}`}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-dim">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="font-mono">{c ? `${c.done}/${c.total} shots` : "0 shots"}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      {themeOpen && <ThemePickerModal onClose={() => setThemeOpen(false)} />}
    </div>
  );
}
