import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Check,
  CheckCircle2,
  Circle,
  Clapperboard,
  Download,
  GripVertical,
  LayoutGrid,
  Lightbulb,
  List,
  Pencil,
  Plus,
  Printer,
  SkipForward,
  Sun,
  Trash2,
} from "lucide-react";
import { db, touchProject, uid } from "../../store/db";
import { toast } from "../../store/ui";
import { navigate } from "../../app/router";
import { Modal } from "../../components/Modal";
import { onLiquidMove } from "../../lib/liquid";
import { atLocal, phaseLabel, sunSummary } from "../sun/sun";
import { exportShotsCsv, printCallSheet } from "./exportShotList";
import type { Project, Shot, ShotSize, ShotStatus } from "../../types";

const SHOT_SIZES: ShotSize[] = ["ECU", "CU", "MCU", "MS", "MWS", "WS", "EWS", "OTS", "POV", "Insert"];

function SunChip({ shot, project }: { shot: Shot; project: Project }) {
  const loc = shot.location ?? project.location;
  if (!shot.plannedTime) return <span className="text-dim/50">—</span>;
  const dt = atLocal(shot.plannedDate ?? project.date, shot.plannedTime);
  if (!dt || !loc) {
    return <span className="font-mono text-xs text-dim">{shot.plannedTime}</span>;
  }
  const s = sunSummary(dt, loc.lat, loc.lng);
  const isGolden = s.phase === "golden";
  const isBlue = s.phase === "blue";
  const isDown = s.pos.altitude < 0;
  const isHarsh = s.pos.altitude > 55;
  const tone = isGolden
    ? "text-accent bg-tint"
    : isBlue
      ? "text-sky-300 bg-sky-500/15"
      : isDown
        ? "text-bad bg-bad/15"
        : isHarsh
          ? "text-warn bg-warn/15"
          : "text-dim bg-fill";

  return (
    <button
      onClick={() => {
        if (shot.plannedTime) sessionStorage.setItem("cinestage:sun-time", shot.plannedTime);
        navigate({ projectId: project.id, module: "sun" });
      }}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85 ${tone}`}
      title={`${phaseLabel[s.phase]} · ${s.text} · ~${Math.round(s.kelvin)}K`}
    >
      <Sun size={11} />
      <span>{shot.plannedTime}</span>
      <span className="opacity-80">
        {isGolden ? "Golden" : isBlue ? "Blue" : isDown ? "Down" : `${Math.round(s.pos.altitude)}°`}
      </span>
    </button>
  );
}

export default function ShotList({ project }: { project: Project }) {
  const shots = useLiveQuery(
    () => db.shots.where("projectId").equals(project.id).sortBy("order"),
    [project.id],
  );
  const setups = useLiveQuery(
    () => db.lighting.where("projectId").equals(project.id).toArray(),
    [project.id],
  );
  const frames = useLiveQuery(
    () => db.frames.where("projectId").equals(project.id).toArray(),
    [project.id],
  );

  const [view, setView] = useState<"table" | "cards">("table");
  const [shootDay, setShootDay] = useState(false);
  const [filterStatus, setFilterStatus] = useState<"all" | ShotStatus>("all");
  const [filterSetup, setFilterSetup] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Shot | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const setupMap = useMemo(() => new Map((setups ?? []).map((s) => [s.id, s])), [setups]);
  const frameCountByShot = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of frames ?? []) {
      if (f.shotId) m.set(f.shotId, (m.get(f.shotId) ?? 0) + 1);
    }
    return m;
  }, [frames]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (shots ?? []).filter((s) => {
      if (filterStatus !== "all" && s.status !== filterStatus) return false;
      if (filterSetup !== "all") {
        if (filterSetup === "none" && s.lightingSetupId) return false;
        if (filterSetup !== "none" && s.lightingSetupId !== filterSetup) return false;
      }
      if (q) {
        const hay = `${s.number} ${s.title} ${s.description} ${s.lens ?? ""} ${s.locationLabel ?? ""} ${s.talent ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shots, filterStatus, filterSetup, search]);

  const doneCount = (shots ?? []).filter((s) => s.status === "shot").length;
  const totalCount = shots?.length ?? 0;
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

  const addShot = async () => {
    const list = shots ?? [];
    const nextOrder = list.length ? Math.max(...list.map((s) => s.order)) + 1 : 0;
    const nextNum = String(list.length + 1);
    const shot: Shot = {
      id: uid(),
      projectId: project.id,
      order: nextOrder,
      number: nextNum,
      title: "",
      description: "",
      type: "photo",
      size: "MS",
      status: "todo",
      createdAt: Date.now(),
    };
    await db.shots.add(shot);
    await touchProject(project.id);
    setEditing(shot);
  };

  const patchShot = async (id: string, patch: Partial<Shot>) => {
    await db.shots.update(id, patch);
    await touchProject(project.id);
  };

  const cycleStatus = async (s: Shot) => {
    const next: ShotStatus = s.status === "todo" ? "shot" : s.status === "shot" ? "skipped" : "todo";
    await patchShot(s.id, { status: next });
  };

  const removeShot = async (s: Shot) => {
    if (!confirm(`Delete shot ${s.number} "${s.title || "Untitled"}"?`)) return;
    await db.shots.delete(s.id);
    await touchProject(project.id);
    if (editing?.id === s.id) setEditing(null);
    toast("Shot deleted");
  };

  const reorder = async (fromId: string, toId: string) => {
    if (fromId === toId || !shots) return;
    const list = [...shots];
    const fromIdx = list.findIndex((s) => s.id === fromId);
    const toIdx = list.findIndex((s) => s.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    await db.transaction("rw", db.shots, async () => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].order !== i) await db.shots.update(list[i].id, { order: i });
      }
    });
  };

  const openLighting = (setupId: string) => {
    sessionStorage.setItem("cinestage:load-lighting", setupId);
    navigate({ projectId: project.id, module: "lighting" });
  };

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={addShot}>
          <Plus size={14} /> Add shot
        </button>

        <input
          className="input h-7 w-44 text-xs"
          placeholder="Filter shots…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <select
          className="input h-7 w-28 text-xs"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as any)}
          aria-label="Filter by status"
        >
          <option value="all">All status</option>
          <option value="todo">To do</option>
          <option value="shot">Shot ✓</option>
          <option value="skipped">Skipped</option>
        </select>

        <select
          className="input h-7 w-36 text-xs"
          value={filterSetup}
          onChange={(e) => setFilterSetup(e.target.value)}
          aria-label="Filter by lighting setup"
        >
          <option value="all">All lighting</option>
          <option value="none">No setup</option>
          {setups?.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>

        <button
          className={`btn btn-sm ${shootDay ? "bg-good/20 text-good" : ""}`}
          onClick={() => {
            setShootDay((v) => !v);
            if (!shootDay) setView("cards");
          }}
          title="Big checkboxes & progress bar for on-set use"
        >
          <CheckCircle2 size={14} /> Shoot day
        </button>

        <div className="ml-auto flex items-center gap-1">
          <button
            className={`btn btn-icon btn-sm ${view === "table" ? "bg-tint text-accent" : "btn-ghost"}`}
            onClick={() => setView("table")}
            title="Table view"
            aria-label="Table view"
          >
            <List size={14} />
          </button>
          <button
            className={`btn btn-icon btn-sm ${view === "cards" ? "bg-tint text-accent" : "btn-ghost"}`}
            onClick={() => setView("cards")}
            title="Card view"
            aria-label="Card view"
          >
            <LayoutGrid size={14} />
          </button>
          <button
            className="btn btn-sm"
            onClick={() => exportShotsCsv(project, shots ?? [], setups ?? [])}
            disabled={!totalCount}
            title="Export CSV"
          >
            <Download size={13} /> CSV
          </button>
          <button
            className="btn btn-sm"
            onClick={() => printCallSheet(project, shots ?? [], setups ?? [])}
            disabled={!totalCount}
            title="Print / Save PDF call sheet"
          >
            <Printer size={13} /> PDF
          </button>
        </div>
      </header>

      {/* Progress bar */}
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-panel/60 px-4 py-1.5 text-xs text-dim">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill">
          <div className="h-full rounded-full bg-good transition-[width] duration-200 ease-out" style={{ width: `${pct}%` }} />
        </div>
        <span className="font-mono">
          <strong className="text-ink">{doneCount}</strong> / {totalCount} shot ({pct}%)
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {totalCount === 0 ? (
          <div className="mx-auto mt-12 max-w-md rounded-xl border border-dashed border-line p-8 text-center">
            <p className="mb-1 text-sm font-medium text-ink">No shots yet</p>
            <p className="mb-4 text-xs text-dim">
              Build your shot list with lens, framing, planned time (with live sun info) and linked lighting setups.
            </p>
            <button className="btn btn-primary" onClick={addShot}>
              <Plus size={14} /> Add first shot
            </button>
          </div>
        ) : view === "table" ? (
          <div className="card overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-panel text-[11px] uppercase tracking-wide text-dim">
                  <th className="w-7 px-2 py-2" />
                  <th className="w-9 px-2 py-2 text-center">✓</th>
                  <th className="w-16 px-2 py-2">#</th>
                  <th className="min-w-[200px] px-2 py-2">Shot</th>
                  <th className="w-20 px-2 py-2">Type</th>
                  <th className="w-20 px-2 py-2">Size</th>
                  <th className="w-28 px-2 py-2">Lens / Move</th>
                  <th className="w-36 px-2 py-2">Time / Sun</th>
                  <th className="w-36 px-2 py-2">Lighting</th>
                  <th className="w-16 px-2 py-2 text-center">Board</th>
                  <th className="w-20 px-2 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const setup = s.lightingSetupId ? setupMap.get(s.lightingSetupId) : undefined;
                  const fCount = frameCountByShot.get(s.id) ?? 0;
                  return (
                    <tr
                      key={s.id}
                      draggable
                      onDragStart={() => setDragId(s.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragId) reorder(dragId, s.id);
                        setDragId(null);
                      }}
                      className={`border-b border-line/70 transition-colors hover:bg-fill/40 ${
                        s.status === "shot" ? "opacity-65" : s.status === "skipped" ? "opacity-45" : ""
                      }`}
                    >
                      <td className="cursor-grab px-1.5 py-2 text-dim/50 hover:text-dim">
                        <GripVertical size={13} />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          onClick={() => cycleStatus(s)}
                          title={`Status: ${s.status} (click to cycle)`}
                          aria-label="Toggle shot status"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-fill"
                        >
                          {s.status === "shot" ? (
                            <CheckCircle2 size={16} className="text-good" />
                          ) : s.status === "skipped" ? (
                            <SkipForward size={15} className="text-warn" />
                          ) : (
                            <Circle size={16} className="text-dim" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          className="w-12 rounded bg-transparent px-1 py-0.5 font-mono font-semibold text-ink outline-none focus:bg-bg focus:ring-1 focus:ring-accent/60"
                          value={s.number}
                          onChange={(e) => patchShot(s.id, { number: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          className="w-full rounded bg-transparent px-1 py-0.5 font-medium text-ink outline-none placeholder:text-dim/50 focus:bg-bg focus:ring-1 focus:ring-accent/60"
                          placeholder="Shot title…"
                          value={s.title}
                          onChange={(e) => patchShot(s.id, { title: e.target.value })}
                        />
                        {s.description && <div className="truncate px-1 text-[11px] text-dim">{s.description}</div>}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          className="rounded bg-fill px-1.5 py-0.5 text-[11px] text-ink outline-none"
                          value={s.type}
                          onChange={(e) => patchShot(s.id, { type: e.target.value as "photo" | "video" })}
                        >
                          <option value="photo">Photo</option>
                          <option value="video">Video</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          className="rounded bg-fill px-1.5 py-0.5 text-[11px] text-ink outline-none"
                          value={s.size ?? ""}
                          onChange={(e) => patchShot(s.id, { size: (e.target.value || undefined) as ShotSize | undefined })}
                        >
                          <option value="">—</option>
                          {SHOT_SIZES.map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1.5 text-dim">
                        <div className="truncate text-ink">{s.lens || "—"}</div>
                        {s.movement && <div className="truncate text-[11px] text-dim">{s.movement}</div>}
                      </td>
                      <td className="px-2 py-1.5">
                        <SunChip shot={s} project={project} />
                      </td>
                      <td className="px-2 py-1.5">
                        {setup ? (
                          <button
                            onClick={() => openLighting(setup.id)}
                            className="inline-flex max-w-[130px] items-center gap-1 rounded-full bg-tint px-2 py-0.5 text-[11px] font-medium text-accent hover:brightness-110"
                            title="Open in Lighting simulator"
                          >
                            <Lightbulb size={11} className="shrink-0" />
                            <span className="truncate">{setup.name}</span>
                          </button>
                        ) : (
                          <span className="text-dim/50">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {fCount > 0 ? (
                          <button
                            onClick={() => navigate({ projectId: project.id, module: "storyboard" })}
                            className="chip hover:text-ink"
                            title="View in Storyboard"
                          >
                            <Clapperboard size={11} /> {fCount}
                          </button>
                        ) : (
                          <span className="text-dim/50">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => setEditing(s)}
                          title="Edit full details"
                          aria-label="Edit shot"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm text-bad"
                          onClick={() => removeShot(s)}
                          title="Delete shot"
                          aria-label="Delete shot"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3">
            {filtered.map((s) => {
              const setup = s.lightingSetupId ? setupMap.get(s.lightingSetupId) : undefined;
              const isShot = s.status === "shot";
              return (
                <div
                  key={s.id}
                  className={`card card-interactive cv-auto flex flex-col gap-2.5 p-3.5 ${
                    isShot ? "border-good/40 bg-card/60 opacity-75" : ""
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      onClick={() => patchShot(s.id, { status: isShot ? "todo" : "shot" })}
                      className={`mt-0.5 flex shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        shootDay ? "h-10 w-10" : "h-7 w-7"
                      } ${
                        isShot
                          ? "border-good bg-good/20 text-good"
                          : "border-line bg-bg text-dim hover:border-accent"
                      }`}
                      title={isShot ? "Mark as to-do" : "Mark as shot"}
                      aria-label="Toggle shot complete"
                    >
                      {isShot ? <Check size={shootDay ? 20 : 15} /> : <span className="font-mono text-xs">{s.number}</span>}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-dim">#{s.number}</span>
                        <span className="chip">{s.type}</span>
                        {s.size && <span className="chip">{s.size}</span>}
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-ink">
                        {s.title || "Untitled shot"}
                      </div>
                    </div>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      onClick={() => setEditing(s)}
                      title="Edit details"
                      aria-label="Edit details"
                    >
                      <Pencil size={13} />
                    </button>
                  </div>

                  {s.description && <p className="line-clamp-2 text-xs text-dim">{s.description}</p>}

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {s.lens && <span className="chip">{s.lens}</span>}
                    {s.aperture && <span className="chip">{s.aperture}</span>}
                    {s.movement && <span className="chip">{s.movement}</span>}
                    {s.plannedTime && <SunChip shot={s} project={project} />}
                    {setup && (
                      <button
                        onClick={() => openLighting(setup.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-tint px-2 py-0.5 text-[11px] font-medium text-accent"
                      >
                        <Lightbulb size={11} /> {setup.name}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing && (
        <ShotEditModal
          shot={editing}
          setups={setups ?? []}
          onClose={() => setEditing(null)}
          onSave={async (updated) => {
            await db.shots.put(updated);
            await touchProject(project.id);
            setEditing(null);
            toast("Shot saved", "good");
          }}
          onDelete={() => removeShot(editing)}
        />
      )}
    </div>
  );
}

function ShotEditModal({
  shot,
  setups,
  onClose,
  onSave,
  onDelete,
}: {
  shot: Shot;
  setups: { id: string; name: string }[];
  onClose: () => void;
  onSave: (s: Shot) => void;
  onDelete: () => void;
}) {
  const [form, setForm] = useState<Shot>({ ...shot });
  const set = <K extends keyof Shot>(k: K, v: Shot[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Modal
      title={`Edit shot #${form.number}`}
      onClose={onClose}
      width={600}
      footer={
        <>
          <button className="btn btn-ghost mr-auto text-bad" onClick={onDelete}>
            <Trash2 size={14} /> Delete
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onSave(form)}>
            Save shot
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Shot #</label>
          <input className="input" value={form.number} onChange={(e) => set("number", e.target.value)} />
        </div>
        <div>
          <label className="label">Type</label>
          <select className="input" value={form.type} onChange={(e) => set("type", e.target.value as any)}>
            <option value="photo">Photo</option>
            <option value="video">Video</option>
          </select>
        </div>

        <div className="col-span-2">
          <label className="label">Title</label>
          <input
            className="input"
            autoFocus
            placeholder="e.g. Hero portrait against sunset window"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
          />
        </div>

        <div className="col-span-2">
          <label className="label">Description / Framing notes</label>
          <textarea
            className="input"
            rows={2}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </div>

        <div>
          <label className="label">Shot size</label>
          <select
            className="input"
            value={form.size ?? ""}
            onChange={(e) => set("size", (e.target.value || undefined) as ShotSize | undefined)}
          >
            <option value="">—</option>
            {SHOT_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Camera movement</label>
          <input
            className="input"
            placeholder="Static, handheld, gimbal push-in…"
            value={form.movement ?? ""}
            onChange={(e) => set("movement", e.target.value || undefined)}
          />
        </div>

        <div>
          <label className="label">Lens</label>
          <input
            className="input"
            placeholder="50mm, 24-70mm…"
            value={form.lens ?? ""}
            onChange={(e) => set("lens", e.target.value || undefined)}
          />
        </div>
        <div>
          <label className="label">Camera angle</label>
          <input
            className="input"
            placeholder="Eye level, low angle…"
            value={form.angle ?? ""}
            onChange={(e) => set("angle", e.target.value || undefined)}
          />
        </div>

        <div className="col-span-2 grid grid-cols-4 gap-2">
          <div>
            <label className="label">Aperture</label>
            <input
              className="input"
              placeholder="f/1.8"
              value={form.aperture ?? ""}
              onChange={(e) => set("aperture", e.target.value || undefined)}
            />
          </div>
          <div>
            <label className="label">Shutter</label>
            <input
              className="input"
              placeholder="1/250"
              value={form.shutter ?? ""}
              onChange={(e) => set("shutter", e.target.value || undefined)}
            />
          </div>
          <div>
            <label className="label">ISO</label>
            <input
              className="input"
              placeholder="100"
              value={form.iso ?? ""}
              onChange={(e) => set("iso", e.target.value || undefined)}
            />
          </div>
          <div>
            <label className="label">FPS</label>
            <input
              className="input"
              placeholder="24"
              value={form.fps ?? ""}
              onChange={(e) => set("fps", e.target.value || undefined)}
            />
          </div>
        </div>

        <div>
          <label className="label">Planned time (for sun info)</label>
          <input
            className="input"
            type="time"
            value={form.plannedTime ?? ""}
            onChange={(e) => set("plannedTime", e.target.value || undefined)}
          />
        </div>
        <div>
          <label className="label">Lighting setup</label>
          <select
            className="input"
            value={form.lightingSetupId ?? ""}
            onChange={(e) => set("lightingSetupId", e.target.value || undefined)}
          >
            <option value="">None</option>
            {setups.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">Location note</label>
          <input
            className="input"
            placeholder="Rooftop east corner"
            value={form.locationLabel ?? ""}
            onChange={(e) => set("locationLabel", e.target.value || undefined)}
          />
        </div>
        <div>
          <label className="label">Gear / Props / Talent</label>
          <input
            className="input"
            placeholder="ND filter, reflector, model A"
            value={form.gear ?? ""}
            onChange={(e) => set("gear", e.target.value || undefined)}
          />
        </div>
      </div>
    </Modal>
  );
}
