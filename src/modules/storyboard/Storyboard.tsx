import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Grid3X3,
  Highlighter,
  ImagePlus,
  Layers,
  ListPlus,
  Pen,
  Plus,
  Printer,
  Redo2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { db, kvGet, kvSet, touchProject, uid } from "../../store/db";
import { toast } from "../../store/ui";
import { Modal } from "../../components/Modal";
import { onLiquidMove } from "../../lib/liquid";
import { ASPECT_RATIOS, reorderList, strokeToSvgPath } from "./sbUtils";
import { FrameCanvas, FramePreview, type DrawTool } from "./FrameCanvas";
import type { Project, Shot, StoryFrame, Stroke } from "../../types";

const COLORS = ["#e6e3de", "#f2ab84", "#ef8a80", "#7fb2e5", "#8fd19e", "#e8c36b"];

export default function Storyboard({ project }: { project: Project }) {
  const frames = useLiveQuery(
    () => db.frames.where("projectId").equals(project.id).sortBy("order"),
    [project.id],
  );
  const shots = useLiveQuery(
    () => db.shots.where("projectId").equals(project.id).sortBy("order"),
    [project.id],
  );

  const [aspectId, setAspectId] = useState("16:9");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  useEffect(() => {
    kvGet<string>(`sb-aspect:${project.id}`, "16:9").then(setAspectId);
  }, [project.id]);

  const setAspect = (id: string) => {
    setAspectId(id);
    kvSet(`sb-aspect:${project.id}`, id);
  };

  const aspectRatio = ASPECT_RATIOS.find((a) => a.id === aspectId)?.ratio ?? 16 / 9;
  const shotMap = useMemo(() => new Map((shots ?? []).map((s) => [s.id, s])), [shots]);
  const totalSec = (frames ?? []).reduce((sum, f) => sum + (f.durationSec ?? 0), 0);

  const addFrame = async (shotId?: string) => {
    const list = frames ?? [];
    const nextOrder = list.length ? Math.max(...list.map((f) => f.order)) + 1 : 0;
    const shot = shotId ? shotMap.get(shotId) : undefined;
    const f: StoryFrame = {
      id: uid(),
      projectId: project.id,
      shotId,
      order: nextOrder,
      strokes: [],
      caption: shot ? shot.title : "",
      action: shot ? shot.description : "",
      dialogue: "",
      durationSec: shot?.durationSec ?? 3,
      createdAt: Date.now(),
    };
    await db.frames.add(f);
    await touchProject(project.id);
    setEditingId(f.id);
  };

  const addFromShots = async () => {
    const existingShotIds = new Set((frames ?? []).map((f) => f.shotId).filter(Boolean));
    const missing = (shots ?? []).filter((s) => !existingShotIds.has(s.id));
    if (missing.length === 0) {
      toast("All shots already have storyboard frames.", "info");
      return;
    }
    let nextOrder = (frames ?? []).length ? Math.max(...(frames ?? []).map((f) => f.order)) + 1 : 0;
    const newFrames: StoryFrame[] = missing.map((sh) => ({
      id: uid(),
      projectId: project.id,
      shotId: sh.id,
      order: nextOrder++,
      strokes: [],
      caption: sh.title || `Shot #${sh.number}`,
      action: sh.description || "",
      dialogue: "",
      durationSec: sh.durationSec ?? 3,
      createdAt: Date.now(),
    }));
    await db.frames.bulkAdd(newFrames);
    await touchProject(project.id);
    toast(`Created ${newFrames.length} frames from Shot list`, "good");
  };

  const duplicateFrame = async (f: StoryFrame) => {
    const list = frames ?? [];
    const nextOrder = list.length ? Math.max(...list.map((x) => x.order)) + 1 : 0;
    await db.frames.add({ ...f, id: uid(), order: nextOrder, createdAt: Date.now() });
    await touchProject(project.id);
    toast("Frame duplicated");
  };

  const deleteFrame = async (f: StoryFrame) => {
    if (!confirm("Delete this storyboard frame?")) return;
    await db.frames.delete(f.id);
    await touchProject(project.id);
    if (editingId === f.id) setEditingId(null);
  };

  const handleReorder = async (fromId: string, toId: string) => {
    if (!frames) return;
    const next = reorderList(frames, fromId, toId);
    await db.transaction("rw", db.frames, async () => {
      for (let i = 0; i < next.length; i++) {
        if (next[i].order !== i) await db.frames.update(next[i].id, { order: i });
      }
    });
  };

  const printSheet = async () => {
    if (!frames?.length) return;
    const w = window.open("", "_blank", "width=1100,height=800");
    if (!w) return;
    const W = 400,
      H = Math.round(W / aspectRatio);
    const esc = (s: string) =>
      s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

    const blobToDataUrl = (b: Blob) =>
      new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result || ""));
        r.readAsDataURL(b);
      });

    const cardParts = await Promise.all(
      frames.map(async (f, idx) => {
        const sh = f.shotId ? shotMap.get(f.shotId) : undefined;
        const imgData = f.image ? await blobToDataUrl(f.image) : "";
        const svgStrokes = f.strokes
          .map((s) => {
            if (s.tool === "arrow" && s.points.length >= 2) {
              const a = s.points[0],
                b = s.points[s.points.length - 1];
              return `<line x1="${a[0] * W}" y1="${a[1] * H}" x2="${b[0] * W}" y2="${b[1] * H}" stroke="${s.color === "#e6e3de" ? "#111" : s.color}" stroke-width="3" />`;
            }
            const d = strokeToSvgPath(s, W, H);
            return `<path d="${d}" fill="${s.color === "#e6e3de" ? "#111" : s.color}" opacity="${s.tool === "marker" ? 0.4 : 0.95}" />`;
          })
          .join("");
        return `<div class="frame">
          <div class="box">${imgData ? `<img src="${imgData}" class="bg" />` : ""}<svg viewBox="0 0 ${W} ${H}">${svgStrokes}</svg></div>
          <div class="meta"><strong>#${idx + 1}${sh ? ` (Shot ${esc(sh.number)})` : ""}</strong> ${f.durationSec ? `· ${f.durationSec}s` : ""}</div>
          <div class="cap">${esc(f.caption || "")}</div>
          ${f.action ? `<div class="sub">${esc(f.action)}</div>` : ""}
          ${f.dialogue ? `<div class="sub"><em>"${esc(f.dialogue)}"</em></div>` : ""}
        </div>`;
      }),
    );
    const cards = cardParts.join("");

    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(project.name)} — Storyboard</title>
    <style>
      body{font-family:system-ui,sans-serif;margin:18px;color:#111;font-size:11px}
      h1{margin:0 0 12px;font-size:18px}
      .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .frame{break-inside:avoid}
      .box{position:relative;border:1px solid #333;background:#fff;aspect-ratio:${aspectRatio};overflow:hidden}
      .box .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
      .box svg{position:relative;width:100%;height:100%;display:block}
      .meta{margin-top:4px;font-size:11px}
      .cap{font-weight:600;margin-top:2px}
      .sub{color:#555;margin-top:2px}
      @page{size:A4 landscape;margin:10mm}
    </style></head>
    <body><h1>${esc(project.name)} — Storyboard (${aspectId}, ${totalSec}s total)</h1><div class="grid">${cards}</div>
    <script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  };

  const editingIdx = frames ? frames.findIndex((f) => f.id === editingId) : -1;
  const editingFrame = editingIdx >= 0 ? frames![editingIdx] : null;
  const prevFrame = editingIdx > 0 ? frames![editingIdx - 1] : undefined;

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={() => addFrame()}>
          <Plus size={14} /> Add frame
        </button>
        <button className="btn btn-sm" onClick={addFromShots}>
          <ListPlus size={14} /> From shot list
        </button>

        <select
          className="input h-7 w-32 text-xs"
          value={aspectId}
          onChange={(e) => setAspect(e.target.value)}
          aria-label="Frame aspect ratio"
        >
          {ASPECT_RATIOS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>

        <span className="chip ml-auto">
          {frames?.length ?? 0} frames · {totalSec}s total
        </span>
        <button className="btn btn-sm" onClick={printSheet} disabled={!frames?.length}>
          <Printer size={13} /> Print / PDF
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4">
        {!frames || frames.length === 0 ? (
          <div className="mx-auto mt-12 max-w-md rounded-xl border border-dashed border-line p-8 text-center">
            <p className="mb-1 text-sm font-medium text-ink">No storyboard frames yet</p>
            <p className="mb-4 text-xs text-dim">
              Sketch rough frames, draw camera movement arrows, drop in reference stills from the Lighting simulator, and link each frame to a shot.
            </p>
            <div className="flex justify-center gap-2">
              <button className="btn btn-primary" onClick={() => addFrame()}>
                <Plus size={14} /> New frame
              </button>
              {shots && shots.length > 0 && (
                <button className="btn" onClick={addFromShots}>
                  <ListPlus size={14} /> Import from Shot list
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4">
            {frames.map((f, idx) => {
              const sh = f.shotId ? shotMap.get(f.shotId) : undefined;
              return (
                <div
                  key={f.id}
                  draggable
                  onDragStart={() => setDragId(f.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId) handleReorder(dragId, f.id);
                    setDragId(null);
                  }}
                  className="card card-interactive cv-auto group overflow-hidden"
                >
                  <button className="block w-full text-left" onClick={() => setEditingId(f.id)}>
                    <FramePreview strokes={f.strokes} image={f.image} aspectRatio={aspectRatio} />
                  </button>
                  <div className="p-2.5">
                    <div className="mb-1 flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-accent">#{idx + 1}</span>
                      {sh && <span className="chip">Shot {sh.number}</span>}
                      {f.durationSec != null && <span className="chip ml-auto">{f.durationSec}s</span>}
                    </div>
                    <div className="truncate text-xs font-medium text-ink">{f.caption || "Untitled frame"}</div>
                    {f.action && <div className="mt-0.5 line-clamp-2 text-[11px] text-dim">{f.action}</div>}
                    <div className="mt-2 flex justify-end gap-1 opacity-70 group-hover:opacity-100">
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        title="Duplicate frame"
                        aria-label="Duplicate frame"
                        onClick={() => duplicateFrame(f)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        className="btn btn-ghost btn-icon btn-sm text-bad"
                        title="Delete frame"
                        aria-label="Delete frame"
                        onClick={() => deleteFrame(f)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editingFrame && (
        <FrameEditorModal
          frame={editingFrame}
          index={editingIdx}
          total={frames?.length ?? 1}
          prevStrokes={prevFrame?.strokes}
          shots={shots ?? []}
          aspectRatio={aspectRatio}
          onClose={() => setEditingId(null)}
          onNav={(delta) => {
            if (!frames) return;
            const target = frames[editingIdx + delta];
            if (target) setEditingId(target.id);
          }}
        />
      )}
    </div>
  );
}

function FrameEditorModal({
  frame,
  index,
  total,
  prevStrokes,
  shots,
  aspectRatio,
  onClose,
  onNav,
}: {
  frame: StoryFrame;
  index: number;
  total: number;
  prevStrokes?: Stroke[];
  shots: Shot[];
  aspectRatio: number;
  onClose: () => void;
  onNav: (delta: number) => void;
}) {
  const [tool, setTool] = useState<DrawTool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(7);
  const [onion, setOnion] = useState(false);
  const [guides, setGuides] = useState({ thirds: true, cross: false, safe: false });
  const [strokes, setStrokes] = useState<Stroke[]>(frame.strokes);
  const [redoStack, setRedoStack] = useState<Stroke[][]>([]);
  const [undoStack, setUndoStack] = useState<Stroke[][]>([]);
  const [caption, setCaption] = useState(frame.caption);
  const [action, setAction] = useState(frame.action);
  const [dialogue, setDialogue] = useState(frame.dialogue);
  const [durationSec, setDurationSec] = useState(frame.durationSec?.toString() ?? "3");
  const [shotId, setShotId] = useState(frame.shotId ?? "");
  const [image, setImage] = useState<Blob | undefined>(frame.image);
  const fileRef = useRef<HTMLInputElement>(null);

  // Sync when navigating prev/next
  useEffect(() => {
    setStrokes(frame.strokes);
    setUndoStack([]);
    setRedoStack([]);
    setCaption(frame.caption);
    setAction(frame.action);
    setDialogue(frame.dialogue);
    setDurationSec(frame.durationSec?.toString() ?? "3");
    setShotId(frame.shotId ?? "");
    setImage(frame.image);
  }, [frame.id]);

  // Autosave on edits
  useEffect(() => {
    const t = setTimeout(() => {
      db.frames.update(frame.id, {
        strokes,
        caption,
        action,
        dialogue,
        durationSec: parseFloat(durationSec) || undefined,
        shotId: shotId || undefined,
        image,
      });
    }, 200);
    return () => clearTimeout(t);
  }, [frame.id, strokes, caption, action, dialogue, durationSec, shotId, image]);

  const commitStrokes = (next: Stroke[]) => {
    setUndoStack((u) => [...u.slice(-29), strokes]);
    setRedoStack([]);
    setStrokes(next);
  };

  const undo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, strokes]);
    setStrokes(prev);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, strokes]);
    setStrokes(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undoStack, redoStack, strokes]);

  return (
    <Modal title={`Frame #${index + 1} of ${total}`} onClose={onClose} width={960}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-2 md:col-span-8">
          {/* Drawing toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel p-1.5">
            {(
              [
                ["pen", Pen, "Pen"],
                ["marker", Highlighter, "Marker"],
                ["arrow", ArrowUpRight, "Camera / movement arrow"],
                ["eraser", Eraser, "Eraser"],
              ] as const
            ).map(([id, Icon, lbl]) => (
              <button
                key={id}
                className={`btn btn-icon btn-sm ${tool === id ? "bg-tint text-accent" : "btn-ghost"}`}
                onClick={() => setTool(id)}
                title={lbl}
                aria-label={lbl}
              >
                <Icon size={14} />
              </button>
            ))}

            <div className="mx-1 h-4 w-px bg-line" />

            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={`h-5 w-5 rounded-full border-2 ${color === c ? "border-white scale-110" : "border-transparent"}`}
                style={{ background: c }}
                title={`Color ${c}`}
                aria-label={`Color ${c}`}
              />
            ))}

            <input
              type="range"
              min={2}
              max={20}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="ml-1 w-16 accent-[var(--accent)]"
              title="Brush size"
            />

            <div className="mx-1 h-4 w-px bg-line" />

            <button
              className={`btn btn-icon btn-sm ${guides.thirds ? "bg-tint text-accent" : "btn-ghost"}`}
              onClick={() => setGuides((g) => ({ ...g, thirds: !g.thirds }))}
              title="Rule of thirds"
              aria-label="Rule of thirds"
            >
              <Grid3X3 size={14} />
            </button>
            <button
              className={`btn btn-icon btn-sm ${onion ? "bg-tint text-accent" : "btn-ghost"}`}
              onClick={() => setOnion((v) => !v)}
              title="Onion skin (previous frame)"
              aria-label="Onion skin"
              disabled={!prevStrokes}
            >
              <Layers size={14} />
            </button>
            <button
              className="btn btn-icon btn-sm btn-ghost"
              onClick={() => fileRef.current?.click()}
              title="Set background image / still"
              aria-label="Set background image"
            >
              <ImagePlus size={14} />
            </button>
            {image && (
              <button
                className="btn btn-icon btn-sm btn-ghost text-bad"
                onClick={() => setImage(undefined)}
                title="Remove background image"
                aria-label="Remove background image"
              >
                <X size={14} />
              </button>
            )}

            <div className="ml-auto flex items-center gap-1">
              <button className="btn btn-icon btn-sm btn-ghost" onClick={undo} disabled={!undoStack.length} title="Undo" aria-label="Undo">
                <Undo2 size={14} />
              </button>
              <button className="btn btn-icon btn-sm btn-ghost" onClick={redo} disabled={!redoStack.length} title="Redo" aria-label="Redo">
                <Redo2 size={14} />
              </button>
              <button
                className="btn btn-sm btn-ghost text-bad"
                onClick={() => strokes.length && commitStrokes([])}
                disabled={!strokes.length}
              >
                Clear
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setImage(f);
              }}
            />
          </div>

          <FrameCanvas
            strokes={strokes}
            onChange={commitStrokes}
            image={image}
            aspectRatio={aspectRatio}
            tool={tool}
            color={color}
            size={size}
            onionStrokes={onion ? prevStrokes : undefined}
            guides={guides}
          />

          <div className="flex items-center justify-between">
            <button className="btn btn-sm" onClick={() => onNav(-1)} disabled={index <= 0}>
              <ChevronLeft size={14} /> Prev frame
            </button>
            <button className="btn btn-sm" onClick={() => onNav(1)} disabled={index >= total - 1}>
              Next frame <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <div className="space-y-3 md:col-span-4">
          <div>
            <label className="label">Caption / Shot title</label>
            <input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} />
          </div>
          <div>
            <label className="label">Linked shot</label>
            <select className="input" value={shotId} onChange={(e) => setShotId(e.target.value)}>
              <option value="">None</option>
              {shots.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.number} — {s.title || "Untitled"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Action / Camera notes</label>
            <textarea className="input" rows={3} value={action} onChange={(e) => setAction(e.target.value)} />
          </div>
          <div>
            <label className="label">Dialogue / VO</label>
            <textarea className="input" rows={2} value={dialogue} onChange={(e) => setDialogue(e.target.value)} />
          </div>
          <div>
            <label className="label">Duration (seconds)</label>
            <input
              className="input"
              type="number"
              min={0}
              step={0.5}
              value={durationSec}
              onChange={(e) => setDurationSec(e.target.value)}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
