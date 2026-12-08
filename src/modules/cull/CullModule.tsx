import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import exifr from "exifr";
import {
  Check,
  Columns2,
  Flag,
  FolderOpen,
  Grid,
  Maximize2,
  RotateCcw,
  Star,
  X,
  ZoomIn,
} from "lucide-react";
import { db } from "../../store/db";
import { toast } from "../../store/ui";
import { Modal } from "../../components/Modal";
import { onLiquidMove } from "../../lib/liquid";
import { downloadBlob } from "../../lib/projectIO";
import { extractPreviewBlob } from "./rawPreview";
import { buildXmp, markToXmpFields } from "./xmp";
import {
  CULL_LOG_NAME,
  DEFAULT_SORT_RULES,
  executeSort,
  groupFilenames,
  planSort,
  undoLastSort,
  type PhotoGroup,
  type SortRules,
} from "./sorter";
import {
  checkLocalBridge,
  fetchLocalExif,
  localFileUrl,
  localPreviewUrl,
  pickLocalFolder,
  runLocalSort,
  runLocalUndo,
  scanLocalFolder,
} from "./localFsClient";
import type { ColorLabel, CullMark, CullSession, Project } from "../../types";

interface ExifInfo {
  shutter?: string;
  aperture?: string;
  iso?: number;
  focal?: string;
  lens?: string;
  time?: number;
}

const COLOR_MAP: Record<ColorLabel, string> = {
  Red: "#ef8a80",
  Yellow: "#e8c36b",
  Green: "#8fd19e",
  Blue: "#7fb2e5",
  Purple: "#c098f0",
};

const EMPTY_MARK: CullMark = { rating: 0, flag: null };

function formatShutter(exp?: number): string | undefined {
  if (!exp || exp <= 0) return undefined;
  return exp >= 1 ? `${exp.toFixed(1)}s` : `1/${Math.round(1 / exp)}`;
}

async function downscaleBlob(blob: Blob, maxDim = 420): Promise<string> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.8));
    if (out) return URL.createObjectURL(out);
  } catch {
    // fallback
  }
  return URL.createObjectURL(blob);
}

export default function CullModule({ project }: { project: Project }) {
  const hasFsApi = typeof window !== "undefined" && "showDirectoryPicker" in window;
  const sessions = useLiveQuery(
    () => db.cull.where("projectId").equals(project.id).reverse().sortBy("updatedAt"),
    [project.id],
  );

  // Detect whether CineStage's local Vite Node folder bridge is available (works in Firefox, Chrome, Edge!)
  const [hasBridge, setHasBridge] = useState<boolean | null>(null);
  useEffect(() => {
    checkLocalBridge().then(setHasBridge);
  }, []);

  const [mode, setMode] = useState<"none" | "fsapi" | "local" | "files">("none");
  const dirInputRef = useRef<HTMLInputElement>(null);
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [localDir, setLocalDir] = useState<string>("");
  const [pathInput, setPathInput] = useState<string>("");
  const [picking, setPicking] = useState(false);

  const [folderName, setFolderName] = useState<string>("");
  const [groups, setGroups] = useState<PhotoGroup[]>([]);
  const [fileMap, setFileMap] = useState<Map<string, FileSystemFileHandle>>(new Map());
  const [marks, setMarks] = useState<Record<string, CullMark>>({});
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [exifMap, setExifMap] = useState<Record<string, ExifInfo>>({});
  const [hasUndoLog, setHasUndoLog] = useState(false);

  const [view, setView] = useState<"grid" | "loupe" | "compare">("grid");
  const [filter, setFilter] = useState<"all" | "unrated" | "picks" | "stars3" | "rejects">("all");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [thumbSize, setThumbSize] = useState(210);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [loupeUrl, setLoupeUrl] = useState<string | null>(null);
  const [compareUrl, setCompareUrl] = useState<string | null>(null);

  const [sortOpen, setSortOpen] = useState(false);
  const [rules, setRules] = useState<SortRules>(DEFAULT_SORT_RULES);
  const [sorting, setSorting] = useState<{ done: number; total: number } | null>(null);

  const thumbsRef = useRef(thumbs);
  thumbsRef.current = thumbs;
  const loadingSet = useRef(new Set<string>());
  const activeLoadsRef = useRef(0);
  const loadQueueRef = useRef<PhotoGroup[]>([]);

  const revokeBlobThumbs = useCallback(() => {
    Object.values(thumbsRef.current).forEach((u) => {
      if (u.startsWith("blob:")) URL.revokeObjectURL(u);
    });
  }, []);

  useEffect(() => {
    return () => revokeBlobThumbs();
  }, [revokeBlobThumbs]);

  // Open via browser File System Access API (Chrome/Edge)
  const scanFsApiDirectory = useCallback(
    async (handle: FileSystemDirectoryHandle) => {
      revokeBlobThumbs();
      setThumbs({});
      setExifMap({});
      loadingSet.current.clear();
      loadQueueRef.current = [];
      activeLoadsRef.current = 0;

      const names: string[] = [];
      const fMap = new Map<string, FileSystemFileHandle>();
      let foundLog = false;

      for await (const [name, entry] of handle.entries()) {
        if (entry.kind === "file") {
          if (name === CULL_LOG_NAME) foundLog = true;
          names.push(name);
          fMap.set(name, entry as FileSystemFileHandle);
        }
      }

      const grouped = groupFilenames(names);
      setMode("fsapi");
      setDirHandle(handle);
      setLocalDir("");
      setFolderName(handle.name);
      setGroups(grouped);
      setFileMap(fMap);
      setHasUndoLog(foundLog);
      setSelectedIdx(0);

      const sessionId = `${project.id}:${handle.name}`;
      const saved = await db.cull.get(sessionId);
      setMarks(saved?.marks ?? {});
      await db.cull.put({
        id: sessionId,
        projectId: project.id,
        folderName: handle.name,
        dirHandle: handle,
        marks: saved?.marks ?? {},
        updatedAt: Date.now(),
      });
      toast(`Loaded ${grouped.length} photos from "${handle.name}"`, "good");
    },
    [project.id, revokeBlobThumbs],
  );

  // Open via CineStage local Node bridge (works in Firefox, Chrome, Edge, Safari)
  const scanLocalPath = useCallback(
    async (dirPath: string) => {
      try {
        const res = await scanLocalFolder(dirPath);
        revokeBlobThumbs();
        setThumbs({});
        setExifMap({});
        loadingSet.current.clear();
        loadQueueRef.current = [];
        activeLoadsRef.current = 0;

        const grouped = groupFilenames(res.files);
        setMode("local");
        setDirHandle(null);
        setLocalDir(res.dir);
        setPathInput(res.dir);
        setFolderName(res.folderName);
        setGroups(grouped);
        setFileMap(new Map());
        setHasUndoLog(res.hasUndoLog);
        setSelectedIdx(0);

        const sessionId = `${project.id}:local:${res.dir}`;
        const saved = await db.cull.get(sessionId);
        setMarks(saved?.marks ?? {});
        await db.cull.put({
          id: sessionId,
          projectId: project.id,
          folderName: res.folderName,
          folderPath: res.dir,
          marks: saved?.marks ?? {},
          updatedAt: Date.now(),
        });
        toast(`Loaded ${grouped.length} photos from "${res.folderName}"`, "good");
      } catch (e: any) {
        toast(`Could not open folder: ${e?.message ?? e}`, "bad");
      }
    },
    [project.id, revokeBlobThumbs],
  );

  // Open via <input webkitdirectory> fallback (works in Firefox & Safari on static cloud deployments!)
  const scanFileList = useCallback(
    async (fileList: FileList) => {
      const topFiles: File[] = [];
      let detectedFolder = "Shoot folder";
      for (let i = 0; i < fileList.length; i++) {
        const f = fileList[i];
        const rel = (f as any).webkitRelativePath as string | undefined;
        if (rel) {
          const parts = rel.split("/");
          if (parts[0]) detectedFolder = parts[0];
          // Only scan root files of the selected shoot folder (skip Selects/Rejects subfolders)
          if (parts.length > 2) continue;
        }
        topFiles.push(f);
      }

      revokeBlobThumbs();
      setThumbs({});
      setExifMap({});
      loadingSet.current.clear();
      loadQueueRef.current = [];
      activeLoadsRef.current = 0;

      const fMap = new Map<string, FileSystemFileHandle>();
      const names: string[] = [];
      for (const f of topFiles) {
        names.push(f.name);
        fMap.set(f.name, { kind: "file", name: f.name, getFile: async () => f } as unknown as FileSystemFileHandle);
      }

      const grouped = groupFilenames(names);
      setMode("files");
      setDirHandle(null);
      setLocalDir("");
      setFolderName(detectedFolder);
      setGroups(grouped);
      setFileMap(fMap);
      setHasUndoLog(false);
      setSelectedIdx(0);

      const sessionId = `${project.id}:${detectedFolder}`;
      const saved = await db.cull.get(sessionId);
      setMarks(saved?.marks ?? {});
      await db.cull.put({
        id: sessionId,
        projectId: project.id,
        folderName: detectedFolder,
        marks: saved?.marks ?? {},
        updatedAt: Date.now(),
      });
      toast(`Loaded ${grouped.length} photos from "${detectedFolder}"`, "good");
    },
    [project.id, revokeBlobThumbs],
  );

  const openFolder = async () => {
    if (hasBridge) {
      setPicking(true);
      try {
        const picked = await pickLocalFolder();
        if (picked) await scanLocalPath(picked);
      } catch (e: any) {
        toast(`Folder picker failed: ${e?.message ?? e}. You can paste the folder path directly.`, "bad");
      } finally {
        setPicking(false);
      }
      return;
    }
    if (hasFsApi) {
      try {
        const handle = await window.showDirectoryPicker({ mode: "readwrite" });
        await scanFsApiDirectory(handle);
      } catch (e: any) {
        if (e?.name !== "AbortError") toast(`Could not open folder: ${e?.message ?? e}`, "bad");
      }
      return;
    }
    dirInputRef.current?.click();
  };

  const openBrowserPicker = async () => {
    if (!hasFsApi) return;
    try {
      const handle = await window.showDirectoryPicker({ mode: "readwrite" });
      await scanFsApiDirectory(handle);
    } catch (e: any) {
      if (e?.name !== "AbortError") toast(`Could not open folder: ${e?.message ?? e}`, "bad");
    }
  };

  const resumeSession = async (s: CullSession) => {
    if (s.folderPath && hasBridge) {
      await scanLocalPath(s.folderPath);
      return;
    }
    if (s.dirHandle && hasFsApi) {
      try {
        let perm = await s.dirHandle.queryPermission({ mode: "readwrite" });
        if (perm !== "granted") perm = await s.dirHandle.requestPermission({ mode: "readwrite" });
        if (perm !== "granted") return toast("Folder permission denied.", "bad");
        await scanFsApiDirectory(s.dirHandle);
      } catch (e: any) {
        toast(`Could not resume folder: ${e?.message ?? e}`, "bad");
      }
      return;
    }
      toast("Re-select the folder using Browse shoot folder to restore your saved ratings.", "info");
      dirInputRef.current?.click();
  };

  // Debounced mark autosave
  useEffect(() => {
    if (mode === "none" || !folderName) return;
    const t = setTimeout(() => {
      const id = mode === "local" ? `${project.id}:local:${localDir}` : `${project.id}:${folderName}`;
      db.cull.put({
        id,
        projectId: project.id,
        folderName,
        folderPath: mode === "local" ? localDir : undefined,
        dirHandle: mode === "fsapi" ? (dirHandle ?? undefined) : undefined,
        marks,
        updatedAt: Date.now(),
      });
    }, 400);
    return () => clearTimeout(t);
  }, [marks, mode, dirHandle, localDir, folderName, project.id]);

  // Lazy load thumbnail + EXIF for a group with a 4-slot concurrency cap so 1,000+ RAW folders stay 60fps
  const runThumbTask = useCallback(
    async (g: PhotoGroup) => {
      try {
        const previewName = g.jpegName ?? g.rawName;
        if (!previewName) return;

        if (mode === "local" && localDir) {
          // Fetch EXIF directly from the RAW/JPEG header on disk
          fetchLocalExif(localDir, previewName).then((ex) => {
            if (!ex || (!ex.ExposureTime && !ex.FNumber && !ex.ISO && !ex.FocalLength)) return;
            setExifMap((prev) => ({
              ...prev,
              [g.base]: {
                shutter: formatShutter(ex.ExposureTime),
                aperture: ex.FNumber ? `f/${ex.FNumber}` : undefined,
                iso: ex.ISO,
                focal: ex.FocalLength ? `${Math.round(ex.FocalLength)}mm` : undefined,
                lens: ex.LensModel,
                time: ex.DateTimeOriginal,
              },
            }));
          });

          // Server extracts validated 8-bit SOF0/SOF2 JPEG preview from RAW
          const resp = await fetch(localPreviewUrl(localDir, previewName));
          if (!resp.ok) return;
          const blob = await resp.blob();
          const url = await downscaleBlob(blob, 420);
          setThumbs((prev) => ({ ...prev, [g.base]: url }));
          return;
        }

        const fh = fileMap.get(previewName);
        if (!fh) return;
        const file = await fh.getFile();

        exifr
          .parse(file, { pick: ["ExposureTime", "FNumber", "ISO", "FocalLength", "LensModel", "DateTimeOriginal"] })
          .then((ex) => {
            if (!ex) return;
            setExifMap((prev) => ({
              ...prev,
              [g.base]: {
                shutter: formatShutter(ex.ExposureTime),
                aperture: ex.FNumber ? `f/${ex.FNumber}` : undefined,
                iso: ex.ISO,
                focal: ex.FocalLength ? `${Math.round(ex.FocalLength)}mm` : undefined,
                lens: ex.LensModel,
                time: ex.DateTimeOriginal instanceof Date ? ex.DateTimeOriginal.getTime() : undefined,
              },
            }));
          })
          .catch(() => {});

        let url: string | null = null;
        if (g.jpegName) {
          url = await downscaleBlob(file, 420);
        } else {
          try {
            const thumbBuf = await exifr.thumbnail(file);
            if (thumbBuf && thumbBuf.byteLength > 1000) {
              url = URL.createObjectURL(new Blob([thumbBuf], { type: "image/jpeg" }));
            }
          } catch {
            // fallback below
          }
          if (!url) {
            const blob = extractPreviewBlob(await file.arrayBuffer());
            if (blob) url = await downscaleBlob(blob, 420);
          }
        }
        if (url) {
          setThumbs((prev) => ({ ...prev, [g.base]: url! }));
        }
      } catch {
        // ignore unreadable file
      } finally {
        loadingSet.current.delete(g.base);
        activeLoadsRef.current = Math.max(0, activeLoadsRef.current - 1);
        const next = loadQueueRef.current.shift();
        if (next) {
          activeLoadsRef.current++;
          runThumbTask(next);
        }
      }
    },
    [fileMap, mode, localDir],
  );

  const loadThumb = useCallback(
    (g: PhotoGroup) => {
      if (thumbsRef.current[g.base] || loadingSet.current.has(g.base)) return;
      loadingSet.current.add(g.base);
      if (activeLoadsRef.current < 4) {
        activeLoadsRef.current++;
        runThumbTask(g);
      } else {
        loadQueueRef.current.push(g);
      }
    },
    [runThumbTask],
  );

  const filtered = useMemo(() => {
    return groups.filter((g) => {
      const m = marks[g.base] ?? EMPTY_MARK;
      if (filter === "unrated") return m.rating === 0 && !m.flag;
      if (filter === "picks") return m.flag === "pick";
      if (filter === "stars3") return m.rating >= 3;
      if (filter === "rejects") return m.flag === "reject";
      return true;
    });
  }, [groups, marks, filter]);

  const currentGroup = filtered[selectedIdx];
  const nextGroup = filtered[selectedIdx + 1];

  // Load full-res preview for Loupe & Compare
  useEffect(() => {
    let alive = true;
    let u1: string | null = null;
    let u2: string | null = null;

    const loadFull = async (g?: PhotoGroup) => {
      if (!g) return null;
      const name = g.jpegName ?? g.rawName;
      if (!name) return null;

      if (mode === "local" && localDir) {
        return g.jpegName ? localFileUrl(localDir, g.jpegName) : localPreviewUrl(localDir, name);
      }

      const fh = fileMap.get(name);
      if (!fh) return null;
      const file = await fh.getFile();
      if (g.jpegName) return URL.createObjectURL(file);
      const blob = extractPreviewBlob(await file.arrayBuffer());
      return blob ? URL.createObjectURL(blob) : null;
    };

    if (view === "loupe" || view === "compare") {
      setZoomed(false);
      loadFull(currentGroup).then((u) => {
        if (!alive) {
          if (u?.startsWith("blob:")) URL.revokeObjectURL(u);
          return;
        }
        u1 = u;
        setLoupeUrl(u);
      });
      if (view === "compare") {
        loadFull(nextGroup).then((u) => {
          if (!alive) {
            if (u?.startsWith("blob:")) URL.revokeObjectURL(u);
            return;
          }
          u2 = u;
          setCompareUrl(u);
        });
      }
    }
    return () => {
      alive = false;
      if (u1?.startsWith("blob:")) URL.revokeObjectURL(u1);
      if (u2?.startsWith("blob:")) URL.revokeObjectURL(u2);
    };
  }, [view, currentGroup?.base, nextGroup?.base, fileMap, mode, localDir]);

  // Clamp selectedIdx whenever filtered list shrinks (e.g. rating in Unrated filter)
  useEffect(() => {
    setSelectedIdx((i) => Math.max(0, Math.min(i, Math.max(0, filtered.length - 1))));
  }, [filtered.length]);

  const updateMark = useCallback(
    (base: string, patch: Partial<CullMark>, advance = false) => {
      const prevMark = marks[base] ?? EMPTY_MARK;
      const nextMark = { ...prevMark, ...patch };
      const stillMatchesFilter =
        filter === "all" ||
        (filter === "unrated" && nextMark.rating === 0 && !nextMark.flag) ||
        (filter === "picks" && nextMark.flag === "pick") ||
        (filter === "stars3" && nextMark.rating >= 3) ||
        (filter === "rejects" && nextMark.flag === "reject");

      setMarks((prev) => ({
        ...prev,
        [base]: nextMark,
      }));
      if (advance && autoAdvance && stillMatchesFilter) {
        setSelectedIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
      }
    },
    [autoAdvance, filtered.length, filter, marks],
  );

  // Keyboard shortcuts
  const isOpen = mode !== "none";
  useEffect(() => {
    if (!isOpen || sortOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const g = filtered[selectedIdx];
      if (!g) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key >= "0" && e.key <= "5") {
        updateMark(g.base, { rating: Number(e.key) as CullMark["rating"] }, true);
      } else if (e.key.toLowerCase() === "p") {
        updateMark(g.base, { flag: "pick" }, true);
      } else if (e.key.toLowerCase() === "x") {
        updateMark(g.base, { flag: "reject" }, true);
      } else if (e.key.toLowerCase() === "u") {
        updateMark(g.base, { flag: null }, false);
      } else if (e.key === "6") {
        updateMark(g.base, { color: "Red" });
      } else if (e.key === "7") {
        updateMark(g.base, { color: "Yellow" });
      } else if (e.key === "8") {
        updateMark(g.base, { color: "Green" });
      } else if (e.key === "9") {
        updateMark(g.base, { color: "Blue" });
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setView((v) => (v === "loupe" ? "grid" : "loupe"));
      } else if (e.key.toLowerCase() === "c") {
        setView((v) => (v === "compare" ? "grid" : "compare"));
      } else if (e.key.toLowerCase() === "g") {
        setView("grid");
      } else if (e.key.toLowerCase() === "z" && view === "loupe") {
        setZoomed((z) => !z);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, sortOpen, filtered, selectedIdx, updateMark, view]);

  const counts = useMemo(() => {
    let picks = 0,
      rejects = 0,
      unrated = 0;
    for (const g of groups) {
      const m = marks[g.base] ?? EMPTY_MARK;
      if (m.flag === "pick") picks++;
      if (m.flag === "reject") rejects++;
      if (m.rating === 0 && !m.flag) unrated++;
    }
    return { total: groups.length, picks, rejects, unrated };
  }, [groups, marks]);

  const planned = useMemo(() => planSort(groups, marks, rules), [groups, marks, rules]);
  const planSummary = useMemo(() => {
    let selects = 0,
      rejects = 0,
      maybe = 0,
      xmp = 0;
    for (const a of planned) {
      if (a.destFolder === rules.selectsFolder) selects++;
      else if (a.destFolder === rules.rejectsFolder) rejects++;
      else if (a.destFolder === rules.maybeFolder) maybe++;
      if (a.writeXmpName) xmp++;
    }
    return { selects, rejects, maybe, xmp };
  }, [planned, rules]);

  const runSort = async () => {
    if (mode === "local" && localDir) {
      setSorting({ done: 0, total: planned.length });
      try {
        const report = await runLocalSort(localDir, planned);
        setSorting(null);
        setSortOpen(false);
        if (report.errors.length) {
          toast(`Sorted with ${report.errors.length} errors (${report.moved} moved)`, "bad");
        } else {
          toast(`Moved ${report.moved} files · wrote ${report.xmpWritten} XMP sidecars`, "good");
        }
        await scanLocalPath(localDir);
      } catch (e: any) {
        setSorting(null);
        toast(`Sort failed: ${e?.message ?? e}`, "bad");
      }
      return;
    }

    if (mode === "files") {
      // Browser-only mode (Firefox/Safari on cloud static deploy): generate a safe PowerShell sort + XMP sidecar script & CSV summary
      const lines: string[] = [
        "# CineStage Safe Photo Sort & Lightroom XMP Script",
        "# Place this file inside your shoot folder and run: powershell -ExecutionPolicy Bypass -File .\\cinestage-sort.ps1",
        "$ErrorActionPreference = 'Stop'",
      ];
      const dirs = new Set<string>();
      for (const a of planned) {
        if (a.destFolder) dirs.add(a.destFolder);
      }
      for (const d of dirs) {
        lines.push(`New-Item -ItemType Directory -Force -Path ${JSON.stringify(d)} | Out-Null`);
      }
      for (const a of planned) {
        if (a.destFolder) {
          for (const fname of a.group.files) {
            lines.push(
              `if (Test-Path -LiteralPath ${JSON.stringify(fname)}) { Move-Item -LiteralPath ${JSON.stringify(fname)} -Destination ${JSON.stringify(a.destFolder)} }`,
            );
          }
        }
        if (a.writeXmpName && a.mark) {
          const xmpXml = buildXmp(markToXmpFields(a.mark));
          const xmpTarget = a.destFolder ? `${a.destFolder}\\${a.writeXmpName}` : a.writeXmpName;
          const b64 = btoa(unescape(encodeURIComponent(xmpXml)));
          lines.push(
            `[IO.File]::WriteAllBytes(${JSON.stringify(xmpTarget)}, [Convert]::FromBase64String('${b64}'))`,
          );
        }
      }
      lines.push(`Write-Host "CineStage sort complete!" -ForegroundColor Green`);
      downloadBlob(
        `cinestage-sort-${folderName.replace(/[^\w-]+/g, "_")}.ps1`,
        new Blob([lines.join("\r\n")], { type: "text/plain;charset=utf-8" }),
      );
      setSortOpen(false);
      toast("Downloaded cinestage-sort.ps1 (writes XMP sidecars & sorts Selects/Rejects)", "good");
      return;
    }

    if (!dirHandle) return;
    setSorting({ done: 0, total: planned.length });
    const report = await executeSort(dirHandle as any, planned, (done, total) => setSorting({ done, total }));
    setSorting(null);
    setSortOpen(false);
    if (report.errors.length) {
      toast(`Sorted with ${report.errors.length} errors (${report.moved} moved)`, "bad");
    } else {
      toast(`Moved ${report.moved} files · wrote ${report.xmpWritten} XMP sidecars`, "good");
    }
    await scanFsApiDirectory(dirHandle);
  };

  const runUndo = async () => {
    if (!confirm("Move all files from the last sort back to the root shoot folder?")) return;
    if (mode === "local" && localDir) {
      try {
        const res = await runLocalUndo(localDir);
        toast(`Restored ${res.restored} files back to root folder`, res.errors.length ? "bad" : "good");
        await scanLocalPath(localDir);
      } catch (e: any) {
        toast(`Undo failed: ${e?.message ?? e}`, "bad");
      }
      return;
    }

    if (!dirHandle) return;
    try {
      const res = await undoLastSort(dirHandle as any);
      toast(`Restored ${res.restored} files back to root folder`, res.errors.length ? "bad" : "good");
      await scanFsApiDirectory(dirHandle);
    } catch (e: any) {
      toast(`Undo failed: ${e?.message ?? e}`, "bad");
    }
  };

  return (
    <div className="flex h-full flex-col bg-bg">
      <input
        ref={dirInputRef}
        type="file"
        multiple
        hidden
        {...({ webkitdirectory: "", directory: "" } as any)}
        onChange={(e) => {
          const fl = e.target.files;
          if (fl && fl.length > 0) scanFileList(fl);
          e.target.value = "";
        }}
      />
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <button className="btn btn-primary btn-sm" onPointerMove={onLiquidMove} onClick={openFolder} disabled={picking}>
          <FolderOpen size={14} /> {picking ? "Opening picker…" : isOpen ? folderName : "Open shoot folder"}
        </button>

        {isOpen && (
          <>
            <div className="flex items-center gap-1 rounded-lg bg-bg p-0.5 text-xs">
              {(
                [
                  ["all", `All (${counts.total})`],
                  ["unrated", `Unrated (${counts.unrated})`],
                  ["picks", `Picks (${counts.picks})`],
                  ["stars3", "★≥3"],
                  ["rejects", `Rejects (${counts.rejects})`],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  onClick={() => {
                    setFilter(id);
                    setSelectedIdx(0);
                  }}
                  className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                    filter === id ? "bg-tint font-medium text-accent" : "text-dim hover:text-ink"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {view === "grid" && (
                <input
                  type="range"
                  min={140}
                  max={340}
                  value={thumbSize}
                  onChange={(e) => setThumbSize(Number(e.target.value))}
                  className="w-20 accent-[var(--accent)]"
                  title="Thumbnail size"
                />
              )}

              <button
                className={`btn btn-icon btn-sm ${view === "grid" ? "bg-tint text-accent" : "btn-ghost"}`}
                onClick={() => setView("grid")}
                title="Grid view (G)"
                aria-label="Grid view"
              >
                <Grid size={14} />
              </button>
              <button
                className={`btn btn-icon btn-sm ${view === "loupe" ? "bg-tint text-accent" : "btn-ghost"}`}
                onClick={() => setView("loupe")}
                title="Loupe view (Space)"
                aria-label="Loupe view"
              >
                <Maximize2 size={14} />
              </button>
              <button
                className={`btn btn-icon btn-sm ${view === "compare" ? "bg-tint text-accent" : "btn-ghost"}`}
                onClick={() => setView("compare")}
                title="Compare 2-up (C)"
                aria-label="Compare 2-up"
              >
                <Columns2 size={14} />
              </button>

              {hasUndoLog && (
                <button className="btn btn-sm" onClick={runUndo} title="Move files back from last sort">
                  <RotateCcw size={13} /> Undo sort
                </button>
              )}

              <button
                className="btn btn-primary btn-sm"
                onPointerMove={onLiquidMove}
                onClick={() => setSortOpen(true)}
                disabled={groups.length === 0}
              >
                <Check size={14} /> Apply sort
              </button>
            </div>
          </>
        )}
      </header>

      {!isOpen ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6">
          <div className="card max-w-lg p-6 text-center">
            <h2 className="mb-2 text-base font-semibold">Fast photo culling &amp; Lightroom hand-off</h2>
            <p className="mb-4 text-xs leading-relaxed text-dim">
              Open your shoot folder → rate with <span className="kbd">1</span>–<span className="kbd">5</span>,{" "}
              <span className="kbd">P</span> pick, <span className="kbd">X</span> reject → click <strong>Apply sort</strong> to
              move selects into <code className="text-ink">Selects/</code> and rejects into <code className="text-ink">Rejects/</code>{" "}
              with Lightroom-readable XMP star ratings. Files are never deleted, and every sort can be undone.
            </p>

            <div className="flex flex-wrap justify-center gap-2">
              <button className="btn btn-primary" onPointerMove={onLiquidMove} onClick={openFolder} disabled={picking}>
                <FolderOpen size={15} /> {picking ? "Opening picker…" : "Browse shoot folder"}
              </button>
              {hasBridge && hasFsApi && (
                <button className="btn" onPointerMove={onLiquidMove} onClick={openBrowserPicker}>
                  Browser picker
                </button>
              )}
            </div>

            {hasBridge && (
              <div className="mt-4 flex gap-2">
                <input
                  className="input h-8 flex-1 font-mono text-xs"
                  placeholder="Or paste folder path, e.g. D:\Shoots\2026-Portrait"
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && pathInput.trim() && scanLocalPath(pathInput)}
                />
                <button
                  className="btn btn-sm h-8 shrink-0"
                  disabled={!pathInput.trim()}
                  onClick={() => scanLocalPath(pathInput)}
                >
                  Open path
                </button>
              </div>
            )}

            {hasBridge && (
              <div className="mt-2.5 text-[11px] text-good">
                ● Local folder bridge active — works in Firefox, Chrome, and Edge with fast server-side RAW previews
              </div>
            )}

            {sessions && sessions.length > 0 && (
              <div className="mt-5 border-t border-line pt-4 text-left">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-dim">Recent folders</div>
                <div className="space-y-1.5">
                  {sessions.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => resumeSession(s)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-xs hover:border-fill2"
                    >
                      <div className="min-w-0 flex-1 text-left">
                        <div className="truncate font-medium text-ink">{s.folderName}</div>
                        {s.folderPath && <div className="truncate font-mono text-[10px] text-dim">{s.folderPath}</div>}
                      </div>
                      <span className="shrink-0 text-dim">{Object.keys(s.marks).length} rated</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : view === "grid" ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))` }}
          >
            {filtered.map((g, idx) => (
              <ThumbCard
                key={g.base}
                group={g}
                selected={idx === selectedIdx}
                mark={marks[g.base] ?? EMPTY_MARK}
                thumbUrl={thumbs[g.base]}
                exif={exifMap[g.base]}
                onVisible={() => loadThumb(g)}
                onClick={() => setSelectedIdx(idx)}
                onDoubleClick={() => {
                  setSelectedIdx(idx);
                  setView("loupe");
                }}
              />
            ))}
          </div>
        </div>
      ) : view === "compare" ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 bg-black p-2">
          {[
            { g: currentGroup, url: loupeUrl ?? (currentGroup ? thumbs[currentGroup.base] : undefined), label: "Current" },
            { g: nextGroup, url: compareUrl ?? (nextGroup ? thumbs[nextGroup.base] : undefined), label: "Next" },
          ].map((slot, i) => (
            <div key={i} className="relative flex flex-col items-center justify-center overflow-hidden rounded-lg bg-bg">
              {slot.url ? (
                <img src={slot.url} alt="" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-xs text-dim">{slot.g ? "Loading preview…" : "End of list"}</span>
              )}
              {slot.g && (
                <div className="absolute bottom-2 left-2 rounded-md bg-black/75 px-2.5 py-1 text-xs">
                  <span className="font-medium text-ink">{slot.g.displayName}</span>
                  <span className="ml-2 text-accent">{"★".repeat(marks[slot.g.base]?.rating ?? 0)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col bg-black">
          <div
            className={`relative flex min-h-0 flex-1 items-center justify-center ${
              zoomed ? "cursor-zoom-out overflow-auto" : "cursor-zoom-in overflow-hidden"
            }`}
            onClick={() => setZoomed((z) => !z)}
          >
            {currentGroup && (loupeUrl || thumbs[currentGroup.base]) ? (
              <img
                src={loupeUrl ?? thumbs[currentGroup.base]}
                alt={currentGroup.displayName}
                className={zoomed ? "max-w-none" : "max-h-full max-w-full object-contain"}
              />
            ) : (
              <span className="text-xs text-dim">Loading full preview…</span>
            )}

            {/* EXIF + rating overlay */}
            {currentGroup && (
              <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/70 px-3 py-1.5 text-xs backdrop-blur-sm">
                <div className="font-medium text-ink">
                  {currentGroup.displayName}
                  {currentGroup.rawName && <span className="chip ml-1.5">RAW</span>}
                  {currentGroup.jpegName && <span className="chip ml-1">JPG</span>}
                </div>
                {exifMap[currentGroup.base] && (
                  <div className="mt-0.5 font-mono text-[11px] text-dim">
                    {[
                      exifMap[currentGroup.base].focal,
                      exifMap[currentGroup.base].aperture,
                      exifMap[currentGroup.base].shutter,
                      exifMap[currentGroup.base].iso ? `ISO ${exifMap[currentGroup.base].iso}` : undefined,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom rating bar */}
          {currentGroup && (
            <div className="flex h-11 shrink-0 items-center justify-between border-t border-line bg-panel px-4 text-xs">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => {
                  const active = (marks[currentGroup.base]?.rating ?? 0) >= n;
                  return (
                    <button
                      key={n}
                      onClick={() => updateMark(currentGroup.base, { rating: n as CullMark["rating"] }, true)}
                      className={`p-1 ${active ? "text-accent" : "text-dim hover:text-ink"}`}
                      title={`Rate ${n} stars (${n})`}
                      aria-label={`Rate ${n}`}
                    >
                      <Star size={15} fill={active ? "currentColor" : "none"} />
                    </button>
                  );
                })}
                <button
                  className={`btn btn-sm ml-2 ${marks[currentGroup.base]?.flag === "pick" ? "bg-good/20 text-good" : ""}`}
                  onClick={() => updateMark(currentGroup.base, { flag: "pick" }, true)}
                >
                  <Flag size={13} /> Pick (P)
                </button>
                <button
                  className={`btn btn-sm ${marks[currentGroup.base]?.flag === "reject" ? "bg-bad/20 text-bad" : ""}`}
                  onClick={() => updateMark(currentGroup.base, { flag: "reject" }, true)}
                >
                  <X size={13} /> Reject (X)
                </button>
              </div>
              <div className="flex items-center gap-3 text-dim">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(e) => setAutoAdvance(e.target.checked)}
                  />
                  Auto-advance
                </label>
                <button className="btn btn-sm" onClick={() => setZoomed((z) => !z)}>
                  <ZoomIn size={13} /> {zoomed ? "Fit" : "100%"} (Z)
                </button>
                <span className="font-mono">
                  {selectedIdx + 1} / {filtered.length}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sort confirmation modal */}
      {sortOpen && (
        <Modal
          title="Apply folder sort"
          onClose={() => !sorting && setSortOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setSortOpen(false)} disabled={!!sorting}>
                Cancel
              </button>
              <button className="btn btn-primary" onPointerMove={onLiquidMove} onClick={runSort} disabled={!!sorting}>
                {sorting
                  ? `Sorting ${sorting.done}/${sorting.total}…`
                  : mode === "files"
                    ? "Export XMP & Sort Script"
                    : "Move files & write XMP"}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-bg p-3 text-center">
              <div>
                <div className="text-lg font-semibold text-good">{planSummary.selects}</div>
                <div className="text-dim">→ {rules.selectsFolder}/</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-bad">{planSummary.rejects}</div>
                <div className="text-dim">→ {rules.rejectsFolder}/</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-accent">{planSummary.xmp}</div>
                <div className="text-dim">XMP sidecars</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span>Move to {rules.selectsFolder}/ when rating ≥</span>
                <select
                  className="input h-7 w-20 text-xs"
                  value={rules.minSelectRating}
                  onChange={(e) => setRules((r) => ({ ...r, minSelectRating: Number(e.target.value) }))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} ★
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rules.selectPicks}
                  onChange={(e) => setRules((r) => ({ ...r, selectPicks: e.target.checked }))}
                />
                Also move Picked (P) photos to {rules.selectsFolder}/
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rules.moveRejects}
                  onChange={(e) => setRules((r) => ({ ...r, moveRejects: e.target.checked }))}
                />
                Move Rejected (X) photos to {rules.rejectsFolder}/
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rules.moveUnratedToMaybe}
                  onChange={(e) => setRules((r) => ({ ...r, moveUnratedToMaybe: e.target.checked }))}
                />
                Move remaining unrated photos to {rules.maybeFolder}/
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rules.writeXmp}
                  onChange={(e) => setRules((r) => ({ ...r, writeXmp: e.target.checked }))}
                />
                Write star ratings &amp; labels to XMP sidecars (Lightroom Classic)
              </label>
            </div>

            <p className="rounded-lg border border-line bg-panel p-2.5 text-[11px] text-dim">
              Files are <strong>never deleted</strong>. RAW+JPEG pairs move together, and a log is saved so you can click{" "}
              <strong>Undo sort</strong> anytime. (XMP sidecars are written for RAW files; Lightroom reads embedded XMP for JPEG-only files.)
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

const ThumbCard = memo(function ThumbCard({
  group,
  selected,
  mark,
  thumbUrl,
  exif,
  onVisible,
  onClick,
  onDoubleClick,
}: {
  group: PhotoGroup;
  selected: boolean;
  mark: CullMark;
  thumbUrl?: string;
  exif?: ExifInfo;
  onVisible: () => void;
  onClick: () => void;
  onDoubleClick: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible();
          obs.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [onVisible]);

  return (
    <div
      ref={ref}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={`card card-interactive cv-auto group cursor-pointer overflow-hidden ${
        selected ? "ring-2 ring-accent" : ""
      } ${mark.flag === "reject" ? "opacity-50" : ""}`}
    >
      <div className="relative aspect-[3/2] bg-bg">
        {thumbUrl ? (
          <img src={thumbUrl} alt={group.displayName} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] text-dim/60">Loading…</div>
        )}

        {mark.flag && (
          <span
            className={`absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              mark.flag === "pick" ? "bg-good text-bg" : "bg-bad text-bg"
            }`}
          >
            {mark.flag === "pick" ? "PICK" : "REJECT"}
          </span>
        )}
        {mark.color && (
          <span
            className="absolute right-1.5 top-1.5 h-3 w-3 rounded-full border border-black/50"
            style={{ background: COLOR_MAP[mark.color] }}
            title={mark.color}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
        <span className="truncate font-medium text-ink">{group.displayName}</span>
        <span className="shrink-0 text-accent">{mark.rating > 0 ? "★".repeat(mark.rating) : ""}</span>
      </div>
      {exif && (exif.aperture || exif.shutter) && (
        <div className="truncate px-2 pb-1.5 font-mono text-[10px] text-dim">
          {[exif.focal, exif.aperture, exif.shutter, exif.iso ? `ISO ${exif.iso}` : ""].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
});
