import type { PlannedGroupAction, SortReport } from "./sorter";

export interface LocalScanResult {
  dir: string;
  folderName: string;
  files: string[];
  hasUndoLog: boolean;
}

let bridgeMemo: Promise<boolean> | null = null;

/** Cached 1-time check for the local Vite Node bridge (guards against SPA HTML rewrites on static hosts). */
export function checkLocalBridge(): Promise<boolean> {
  if (bridgeMemo) return bridgeMemo;
  bridgeMemo = (async () => {
    try {
      const r = await fetch("/api/localfs/health");
      if (!r.ok) return false;
      const ct = r.headers.get("content-type") ?? "";
      if (!ct.includes("application/json")) return false;
      const j = await r.json();
      return j?.ok === true;
    } catch {
      return false;
    }
  })();
  return bridgeMemo;
}

export async function pickLocalFolder(): Promise<string | null> {
  const r = await fetch("/api/localfs/pick", { method: "POST" });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || "Folder picker failed");
  return j.path ?? null;
}

export async function scanLocalFolder(dir: string): Promise<LocalScanResult> {
  const r = await fetch("/api/localfs/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dir }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || "Failed to scan folder");
  return j;
}

export function localPreviewUrl(dir: string, name: string): string {
  return `/api/localfs/preview?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}&v=2`;
}

export function localFileUrl(dir: string, name: string): string {
  return `/api/localfs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`;
}

export async function fetchLocalExif(dir: string, name: string): Promise<{
  ExposureTime?: number;
  FNumber?: number;
  ISO?: number;
  FocalLength?: number;
  LensModel?: string;
  DateTimeOriginal?: number;
} | null> {
  try {
    const r = await fetch(`/api/localfs/exif?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function runLocalSort(dir: string, actions: PlannedGroupAction[]): Promise<SortReport> {
  const r = await fetch("/api/localfs/sort", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dir, actions }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || "Sort failed");
  return j;
}

export async function runLocalUndo(dir: string): Promise<{ restored: number; errors: string[] }> {
  const r = await fetch("/api/localfs/undo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dir }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || "Undo failed");
  return j;
}
