import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Aperture,
  Download,
  FolderOpen,
  ImagePlus,
  Lightbulb,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { db, touchProject, uid } from "../../store/db";
import { toast } from "../../store/ui";
import { useTheme } from "../../store/theme";
import { Modal } from "../../components/Modal";
import { downloadBlob, safeName } from "../../lib/projectIO";
import { onLiquidMove } from "../../lib/liquid";
import {
  grabThumbnail,
  itemCount,
  loadDocIntoFrame,
  LUXPLOT_SRC,
  normalizeDoc,
  readCurrentDoc,
  syncThemeToFrame,
  toLuxplotFile,
} from "./lightingBridge";
import type { LightingSetup, Project } from "../../types";

function BlobImg({ blob, alt, className }: { blob?: Blob; alt: string; className?: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  if (!url) {
    return (
      <div className={`flex items-center justify-center bg-bg text-dim/50 ${className ?? ""}`}>
        <Lightbulb size={18} />
      </div>
    );
  }
  return <img src={url} alt={alt} className={className} />;
}

export default function LightingModule({ project }: { project: Project }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<number | null>(null);

  const setups = useLiveQuery(
    () => db.lighting.where("projectId").equals(project.id).reverse().sortBy("createdAt"),
    [project.id],
  );
  const shots = useLiveQuery(
    () => db.shots.where("projectId").equals(project.id).sortBy("order"),
    [project.id],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(() => (typeof window !== "undefined" ? window.innerWidth >= 900 : true));
  const [saveOpen, setSaveOpen] = useState(false);
  const [setupName, setSetupName] = useState("");
  const [thumbTargetId, setThumbTargetId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState<string | null>(null);

  // Loading overlay state (prevents raw unstyled flash while CineStudio 3D boots)
  const [loading, setLoading] = useState(true);
  const [loadingLabel, setLoadingLabel] = useState("Initializing CineStudio 3D stage…");
  const [fullscreen, setFullscreen] = useState(false);
  const [theaterFallback, setTheaterFallback] = useState(false);
  const { theme, font } = useTheme();

  // Keep iframe theme & font synced in real time when the user switches appearance
  useEffect(() => {
    syncThemeToFrame(iframeRef.current);
  }, [theme, font]);

  // Reset active setup selection when switching projects (since this module stays mounted)
  useEffect(() => {
    setActiveId(null);
  }, [project.id]);

  // Safety timeout so loading curtain can never get stuck if iframe onLoad raced
  useEffect(() => {
    if (!loading) return;
    const t = window.setTimeout(() => setLoading(false), 3500);
    return () => window.clearTimeout(t);
  }, [loading]);

  // Clear any canvas readiness poller on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, []);

  // Wait until the simulator actually mounts its WebGL canvas before hiding the loading curtain
  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      if (iframe.contentWindow?.location.href === "about:blank") return;
    } catch {
      // ignore cross-origin check error
    }

    syncThemeToFrame(iframe);

    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    const start = Date.now();
    pollTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - start;
      let ready = false;
      try {
        const canvases = iframe.contentDocument?.querySelectorAll("canvas");
        ready = !!canvases && canvases.length > 0 && (canvases[0] as HTMLCanvasElement).width > 0;
      } catch {
        ready = elapsed > 600;
      }
      if (ready || elapsed > 3000) {
        if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
        syncThemeToFrame(iframe);
        // Give Three.js one brief frame to paint before revealing
        window.setTimeout(() => setLoading(false), 180);
      }
    }, 80);
  }, []);

  const loadIntoStage = useCallback(async (setup: LightingSetup) => {
    if (!iframeRef.current) return;
    setLoadingLabel(`Loading "${setup.name}"…`);
    setLoading(true);
    setActiveId(setup.id);
    await loadDocIntoFrame(iframeRef.current, setup.luxplotDoc);
    toast(`Loaded "${setup.name}"`, "good");
  }, []);

  // Check for pending "Open in Lighting" requests from ShotList (works even when kept mounted)
  const checkRequestedSetup = useCallback(() => {
    const req = sessionStorage.getItem("cinestage:load-lighting");
    if (!req || !setups?.length || !iframeRef.current) return;
    const found = setups.find((s) => s.id === req);
    if (found) {
      sessionStorage.removeItem("cinestage:load-lighting");
      loadIntoStage(found);
    }
  }, [setups, loadIntoStage]);

  useEffect(() => {
    checkRequestedSetup();
    window.addEventListener("hashchange", checkRequestedSetup);
    return () => window.removeEventListener("hashchange", checkRequestedSetup);
  }, [checkRequestedSetup]);

  // Sync browser Fullscreen API state + Esc (from parent OR inside iframe) for fallback theater mode
  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(document.fullscreenElement === stageRef.current);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && theaterFallback) setTheaterFallback(false);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "cinestage:esc" && theaterFallback) {
        setTheaterFallback(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKey);
    window.addEventListener("message", onMsg);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("message", onMsg);
    };
  }, [theaterFallback]);

  const isExpanded = fullscreen || theaterFallback;

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen().catch(() => {});
      setTheaterFallback(false);
      return;
    }
    if (theaterFallback) {
      setTheaterFallback(false);
      return;
    }
    if (typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback to full-viewport overlay if Fullscreen API is blocked
      }
    }
    setTheaterFallback(true);
  };

  const reloadSimulator = () => {
    if (!iframeRef.current) return;
    setLoadingLabel("Reloading CineStudio…");
    setLoading(true);
    iframeRef.current.src = LUXPLOT_SRC;
  };

  const handleSaveNew = async () => {
    const doc = readCurrentDoc();
    if (!doc) {
      toast("Move or add a light in the simulator first so it saves a scene.", "bad");
      return;
    }
    const thumb = iframeRef.current ? await grabThumbnail(iframeRef.current) : null;
    const id = uid();
    const record: LightingSetup = {
      id,
      projectId: project.id,
      name: setupName.trim() || `Setup ${(setups?.length ?? 0) + 1}`,
      luxplotDoc: doc,
      thumbnail: thumb ?? undefined,
      createdAt: Date.now(),
    };
    await db.lighting.add(record);
    await touchProject(project.id);
    setActiveId(id);
    setSetupName("");
    setSaveOpen(false);
    toast(`Saved "${record.name}"`, "good");
  };

  const handleUpdateActive = async () => {
    if (!activeId) return setSaveOpen(true);
    const doc = readCurrentDoc();
    if (!doc) return toast("Nothing to save from simulator yet.", "bad");
    const thumb = iframeRef.current ? await grabThumbnail(iframeRef.current) : null;
    const patch: Partial<LightingSetup> = { luxplotDoc: doc };
    if (thumb) patch.thumbnail = thumb;
    await db.lighting.update(activeId, patch);
    await touchProject(project.id);
    toast("Updated lighting setup", "good");
  };

  const handleDelete = async (setup: LightingSetup) => {
    if (!confirm(`Delete lighting setup "${setup.name}"?`)) return;
    await db.lighting.delete(setup.id);
    const linked = (shots ?? []).filter((s) => s.lightingSetupId === setup.id);
    for (const sh of linked) {
      await db.shots.update(sh.id, { lightingSetupId: undefined });
    }
    if (activeId === setup.id) setActiveId(null);
    toast(`Deleted "${setup.name}"`);
  };

  const handleImportJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const doc = normalizeDoc(parsed);
      const id = uid();
      const name = file.name.replace(/\.json$/i, "");
      const rec: LightingSetup = {
        id,
        projectId: project.id,
        name,
        luxplotDoc: doc,
        createdAt: Date.now(),
      };
      await db.lighting.add(rec);
      await touchProject(project.id);
      await loadIntoStage(rec);
    } catch (e: any) {
      toast(`Import failed: ${e.message ?? e}`, "bad");
    }
  };

  const handleExportSetup = (setup: LightingSetup) => {
    const json = JSON.stringify(toLuxplotFile(setup.luxplotDoc), null, 2);
    downloadBlob(`${safeName(setup.name)}.json`, new Blob([json], { type: "application/json" }));
  };

  const handleThumbUpload = async (file: File) => {
    if (!thumbTargetId) return;
    await db.lighting.update(thumbTargetId, { thumbnail: file });
    setThumbTargetId(null);
    toast("Thumbnail updated", "good");
  };

  const toggleShotLink = async (setupId: string, shotId: string, currentlyLinked: boolean) => {
    await db.shots.update(shotId, { lightingSetupId: currentlyLinked ? undefined : setupId });
    await touchProject(project.id);
  };

  const activeSetup = setups?.find((s) => s.id === activeId);

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <button
          className={`btn btn-sm ${drawerOpen ? "bg-tint text-accent" : ""}`}
          onPointerMove={onLiquidMove}
          onClick={() => setDrawerOpen((v) => !v)}
          title="Toggle saved setups drawer"
        >
          <FolderOpen size={14} /> Setups ({setups?.length ?? 0})
        </button>

        {activeSetup && (
          <span className="chip text-ink">
            Active: <strong className="font-semibold text-accent">{activeSetup.name}</strong>
          </span>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {activeSetup && (
            <button
              className="btn btn-sm"
              onPointerMove={onLiquidMove}
              onClick={handleUpdateActive}
              title="Overwrite active setup with current simulator scene"
            >
              <Save size={14} /> Update
            </button>
          )}
          <button
            className="btn btn-primary btn-sm"
            onPointerMove={onLiquidMove}
            onClick={() => {
              setSetupName(`Setup ${(setups?.length ?? 0) + 1}`);
              setSaveOpen(true);
            }}
          >
            <Plus size={14} /> Save setup as…
          </button>
          <button
            className="btn btn-sm"
            onPointerMove={onLiquidMove}
            onClick={() => importRef.current?.click()}
            title="Import CineStudio scene JSON"
          >
            <Upload size={14} /> Import JSON
          </button>
          <button
            className="btn btn-sm"
            onPointerMove={onLiquidMove}
            onClick={toggleFullscreen}
            title="Fullscreen preview"
          >
            <Maximize2 size={14} /> Fullscreen
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onPointerMove={onLiquidMove}
            title="Reload simulator"
            aria-label="Reload simulator"
            onClick={reloadSimulator}
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleImportJson(f);
          }}
        />
        <input
          ref={thumbRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleThumbUpload(f);
          }}
        />
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Mobile/tablet backdrop when setups drawer overlays the 3D stage */}
        {drawerOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[2px] md:hidden"
            style={{ animation: "modal-backdrop-in 150ms ease-out both" }}
            onClick={() => setDrawerOpen(false)}
          />
        )}

        {/* Smooth collapsible setups drawer (slides cleanly like the main Sidebar) */}
        <aside
          className={`z-40 flex shrink-0 flex-col overflow-hidden bg-panel transition-[width,transform,opacity] duration-200 ease-out md:static md:z-auto ${
            drawerOpen
              ? "fixed bottom-0 left-0 top-12 w-64 translate-x-0 border-r border-line opacity-100 md:top-auto md:h-auto"
              : "pointer-events-none fixed bottom-0 left-0 top-12 w-64 -translate-x-full border-r-0 opacity-0 md:static md:w-0 md:translate-x-0"
          }`}
        >
          <div className="w-64 border-b border-line px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-dim">
            Project Lighting Setups
          </div>
          <div className="w-64 flex-1 space-y-2 overflow-y-auto p-2">
            {(!setups || setups.length === 0) && (
              <div className="rounded-lg border border-dashed border-line p-4 text-center text-xs text-dim">
                Build a lighting scene in CineStudio, then click <strong>Save setup as…</strong> to save it here and link it to shots.
              </div>
            )}
            {setups?.map((s) => {
              const isActive = s.id === activeId;
              const linkedCount = (shots ?? []).filter((sh) => sh.lightingSetupId === s.id).length;
              return (
                <div
                  key={s.id}
                  className={`card card-interactive anim-enter overflow-hidden ${
                    isActive ? "border-accent/70 bg-tint" : ""
                  }`}
                >
                  <button
                    className="block w-full text-left"
                    onClick={() => {
                      loadIntoStage(s);
                      if (window.innerWidth < 768) setDrawerOpen(false);
                    }}
                    title="Load setup into simulator"
                  >
                    <BlobImg blob={s.thumbnail} alt={s.name} className="h-24 w-full object-cover" />
                    <div className="px-2.5 pt-2">
                      <div className="truncate text-[13px] font-medium text-ink">{s.name}</div>
                      <div className="text-[11px] text-dim">
                        {itemCount(s.luxplotDoc)} fixtures · {linkedCount} {linkedCount === 1 ? "shot" : "shots"}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center justify-end gap-1 px-2 py-1.5">
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      onPointerMove={onLiquidMove}
                      title="Attach to shots"
                      aria-label="Attach to shots"
                      onClick={() => setAttachOpen(s.id)}
                    >
                      <Link2 size={13} />
                    </button>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      onPointerMove={onLiquidMove}
                      title="Set thumbnail image (e.g. exported still)"
                      aria-label="Set thumbnail"
                      onClick={() => {
                        setThumbTargetId(s.id);
                        thumbRef.current?.click();
                      }}
                    >
                      <ImagePlus size={13} />
                    </button>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      onPointerMove={onLiquidMove}
                      title="Export scene JSON"
                      aria-label="Export scene JSON"
                      onClick={() => handleExportSetup(s)}
                    >
                      <Download size={13} />
                    </button>
                    <button
                      className="btn btn-ghost btn-icon btn-sm text-bad"
                      onPointerMove={onLiquidMove}
                      title="Delete setup"
                      aria-label="Delete setup"
                      onClick={() => handleDelete(s)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Stage container (supports browser Fullscreen API + theater fallback + sleek loading curtain) */}
        <div
          ref={stageRef}
          className={`relative flex min-w-0 flex-1 flex-col bg-bg ${
            theaterFallback ? "fixed inset-0 z-[80]" : ""
          }`}
        >
          {/* Dedicated slim top bar in fullscreen so controls never overlap CineStudio's own header */}
          {isExpanded && (
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-line bg-panel px-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-ink">
                  Cine<span className="text-accent">Studio</span>
                </span>
                {activeSetup && (
                  <span className="chip text-ink">
                    Active: <strong className="font-semibold text-accent">{activeSetup.name}</strong>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  className="btn btn-sm h-7"
                  onPointerMove={onLiquidMove}
                  onClick={() => {
                    if (activeSetup) handleUpdateActive();
                    else {
                      setSetupName(`Setup ${(setups?.length ?? 0) + 1}`);
                      setSaveOpen(true);
                    }
                  }}
                  title="Save current lighting scene"
                >
                  <Save size={13} /> Save setup
                </button>
                <button
                  className="btn btn-primary btn-sm h-7"
                  onPointerMove={onLiquidMove}
                  onClick={toggleFullscreen}
                  title="Exit fullscreen (Esc)"
                >
                  <Minimize2 size={13} /> Exit fullscreen
                </button>
              </div>
            </div>
          )}

          <div className="relative min-h-0 flex-1">
            <iframe
              ref={iframeRef}
              src={LUXPLOT_SRC}
              onLoad={handleIframeLoad}
              title="CineStudio Lighting Simulator"
              className={`h-full w-full border-0 transition-opacity duration-300 ${loading ? "opacity-0" : "opacity-100"}`}
              allow="fullscreen"
            />

            {/* Sleek loading screen while CineStudio 3D engine initializes */}
            <div
              className={`absolute inset-0 z-20 flex flex-col items-center justify-center bg-bg transition-opacity duration-300 ${
                loading ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
            >
              <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
                <div className="absolute inset-0 animate-ping rounded-full bg-accent/15" style={{ animationDuration: "2.2s" }} />
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/30 bg-card shadow-lg shadow-black/30">
                  <Aperture size={26} className="animate-spin text-accent" style={{ animationDuration: "5s" }} />
                </div>
              </div>
              <div className="text-sm font-semibold tracking-tight text-ink">
                Cine<span className="text-accent">Studio</span>
              </div>
              <div className="mt-1 text-xs text-dim">{loadingLabel}</div>
              <div className="mt-4 h-1 w-48 overflow-hidden rounded-full bg-fill">
                <div className="lux-loadbar h-full w-1/2 rounded-full bg-accent" />
              </div>
              <style>{`
                @keyframes lux-slide {
                  0% { transform: translateX(-100%); }
                  50% { transform: translateX(100%); }
                  100% { transform: translateX(260%); }
                }
                .lux-loadbar { animation: lux-slide 1.4s ease-in-out infinite; }
              `}</style>
            </div>
          </div>
        </div>
      </div>

      {saveOpen && (
        <Modal
          title="Save lighting setup"
          onClose={() => setSaveOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setSaveOpen(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSaveNew}>
                Save setup
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <div>
              <label className="label">Setup name</label>
              <input
                className="input"
                autoFocus
                placeholder="e.g. Key Rembrandt + hair rim"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSaveNew()}
              />
            </div>
            <p className="text-xs text-dim">
              Captures the current CineStudio scene. You can also drop an exported camera still or lighting plot as its thumbnail afterwards.
            </p>
          </div>
        </Modal>
      )}

      {attachOpen && (
        <Modal
          title="Attach setup to shots"
          onClose={() => setAttachOpen(null)}
          footer={
            <button className="btn btn-primary" onClick={() => setAttachOpen(null)}>
              Done
            </button>
          }
        >
          {!shots || shots.length === 0 ? (
            <p className="text-dim">No shots in this project yet. Add some in the Shot list first.</p>
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {shots.map((sh) => {
                const linked = sh.lightingSetupId === attachOpen;
                return (
                  <label
                    key={sh.id}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      linked ? "border-accent/60 bg-tint" : "border-line bg-bg hover:border-fill2"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={linked}
                      onChange={() => toggleShotLink(attachOpen, sh.id, linked)}
                    />
                    <span className="font-mono text-dim">{sh.number}</span>
                    <span className="flex-1 truncate font-medium text-ink">{sh.title || "Untitled shot"}</span>
                    <span className="chip">{sh.type}</span>
                  </label>
                );
              })}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
