import { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { ListPlus } from "lucide-react";
import { db, touchProject, uid } from "../../store/db";
import { toast } from "../../store/ui";
import { isLightTheme, useTheme } from "../../store/theme";
import { onLiquidMove } from "../../lib/liquid";
import type { Board, Project, Shot } from "../../types";

export default function Whiteboard({ project }: { project: Project }) {
  const apiRef = useRef<any>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestRef = useRef<Board | null>(null);
  const [initial, setInitial] = useState<Board | null | undefined>(undefined);
  const themeId = useTheme((s) => s.theme);
  const excalTheme = isLightTheme(themeId) ? "light" : "dark";

  useEffect(() => {
    let alive = true;
    latestRef.current = null;
    db.boards.get(project.id).then((b) => {
      if (alive) setInitial(b ?? null);
    });
    return () => {
      alive = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (latestRef.current) {
        db.boards.put(latestRef.current);
      }
    };
  }, [project.id]);

  const handleChange = useCallback(
    (elements: readonly any[], appState: any, files: any) => {
      const safeState = {
        viewBackgroundColor: appState?.viewBackgroundColor ?? "#15161b",
        zoom: appState?.zoom,
        scrollX: appState?.scrollX,
        scrollY: appState?.scrollY,
        gridSize: appState?.gridSize ?? null,
      };
      const board: Board = {
        projectId: project.id,
        elements: elements as unknown[],
        appState: safeState,
        files: files ?? {},
        updatedAt: Date.now(),
      };
      latestRef.current = board;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        db.boards.put(board);
      }, 600);
    },
    [project.id],
  );

  const sendToShotList = async () => {
    const api = apiRef.current;
    if (!api) return;
    const els: any[] = api.getSceneElements() ?? [];
    const sel: Record<string, boolean> = api.getAppState()?.selectedElementIds ?? {};
    const selectedTexts = els.filter((el) => sel[el.id] && el.type === "text" && !el.isDeleted && el.text?.trim());
    if (selectedTexts.length === 0) {
      toast("Select one or more text elements on the board first.", "info");
      return;
    }

    const existing = await db.shots.where("projectId").equals(project.id).sortBy("order");
    let nextOrder = existing.length ? Math.max(...existing.map((s) => s.order)) + 1 : 0;
    let nextNum = existing.length + 1;

    const newShots: Shot[] = selectedTexts.map((el) => {
      const lines = String(el.text).split(/\r?\n/);
      const title = lines[0]?.trim() || "Untitled shot";
      const description = lines.slice(1).join("\n").trim();
      return {
        id: uid(),
        projectId: project.id,
        order: nextOrder++,
        number: String(nextNum++),
        title,
        description,
        type: "photo",
        status: "todo",
        createdAt: Date.now(),
      };
    });

    await db.shots.bulkAdd(newShots);
    await touchProject(project.id);
    toast(`Added ${newShots.length} ${newShots.length === 1 ? "shot" : "shots"} to Shot list`, "good");
  };

  if (initial === undefined) {
    return (
      <div className="flex h-full items-center justify-center text-dim">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-fill2 border-t-accent" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-panel px-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-tight text-ink">Whiteboard</span>
          <span className="hidden text-xs text-dim sm:inline">Moodboards, mind-maps &amp; rough blocking (autosaved)</span>
        </div>
        <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={sendToShotList}>
          <ListPlus size={14} /> Send selected text to Shot list
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <Excalidraw
          excalidrawAPI={(api) => {
            apiRef.current = api;
          }}
          theme={excalTheme}
          initialData={
            initial
              ? {
                  elements: initial.elements as any,
                  appState: {
                    ...(initial.appState as any),
                    collaborators: new Map(),
                    theme: excalTheme,
                  },
                  files: initial.files as any,
                }
              : { appState: { collaborators: new Map(), theme: excalTheme } }
          }
          onChange={handleChange}
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              toggleTheme: false,
            },
          }}
        />
      </div>
    </div>
  );
}
