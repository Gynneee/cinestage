import { buildXmp, markToXmpFields, mergeXmp } from "./xmp";
import type { CullMark } from "../../types";

export const RAW_EXTS = new Set([
  "arw",
  "cr2",
  "cr3",
  "nef",
  "nrw",
  "raf",
  "orf",
  "rw2",
  "dng",
  "pef",
  "srw",
  "3fr",
  "iiq",
]);
export const IMG_EXTS = new Set(["jpg", "jpeg", "png", "webp", "tif", "tiff", "heic"]);
export const CULL_LOG_NAME = "_cinestage-cull-log.json";

export interface PhotoGroup {
  base: string; // canonical lowercase base key
  displayName: string; // original-case base name
  rawName?: string;
  jpegName?: string;
  xmpName?: string;
  files: string[]; // all filenames in this group
}

/** Extract base name and kind from a filename, handling `IMG_001.ARW.xmp` as well as `IMG_001.xmp`. */
export function classifyFile(name: string): { base: string; displayBase: string; kind: "raw" | "img" | "xmp" | "other" } {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xmp")) {
    const withoutXmp = name.slice(0, -4);
    const dot = withoutXmp.lastIndexOf(".");
    if (dot > 0) {
      const innerExt = withoutXmp.slice(dot + 1).toLowerCase();
      if (RAW_EXTS.has(innerExt) || IMG_EXTS.has(innerExt)) {
        const displayBase = withoutXmp.slice(0, dot);
        return { base: displayBase.toLowerCase(), displayBase, kind: "xmp" };
      }
    }
    return { base: withoutXmp.toLowerCase(), displayBase: withoutXmp, kind: "xmp" };
  }
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { base: lower, displayBase: name, kind: "other" };
  const ext = lower.slice(dot + 1);
  const displayBase = name.slice(0, dot);
  if (RAW_EXTS.has(ext)) return { base: displayBase.toLowerCase(), displayBase, kind: "raw" };
  if (IMG_EXTS.has(ext)) return { base: displayBase.toLowerCase(), displayBase, kind: "img" };
  return { base: displayBase.toLowerCase(), displayBase, kind: "other" };
}

export function groupFilenames(names: string[]): PhotoGroup[] {
  const map = new Map<string, PhotoGroup>();
  for (const name of names) {
    if (name === CULL_LOG_NAME || name.startsWith(".")) continue;
    const c = classifyFile(name);
    if (c.kind === "other") continue;
    let g = map.get(c.base);
    if (!g) {
      g = { base: c.base, displayName: c.displayBase, files: [] };
      map.set(c.base, g);
    }
    g.files.push(name);
    if (c.kind === "raw" && !g.rawName) g.rawName = name;
    if (c.kind === "img" && !g.jpegName) g.jpegName = name;
    if (c.kind === "xmp" && !g.xmpName) g.xmpName = name;
  }
  // Drop orphan XMPs without a photo
  return [...map.values()]
    .filter((g) => g.rawName || g.jpegName)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }));
}

export interface SortRules {
  minSelectRating: number; // default 3
  selectPicks: boolean; // default true
  moveRejects: boolean; // default true
  moveUnratedToMaybe: boolean; // default false
  writeXmp: boolean; // default true
  selectsFolder: string; // "Selects"
  rejectsFolder: string; // "Rejects"
  maybeFolder: string; // "Maybe"
}

export const DEFAULT_SORT_RULES: SortRules = {
  minSelectRating: 3,
  selectPicks: true,
  moveRejects: true,
  moveUnratedToMaybe: false,
  writeXmp: true,
  selectsFolder: "Selects",
  rejectsFolder: "Rejects",
  maybeFolder: "Maybe",
};

export interface PlannedGroupAction {
  group: PhotoGroup;
  mark?: CullMark;
  destFolder: string | null; // null = leave in place
  writeXmpName?: string; // basename.xmp if RAW exists and writeXmp is on
}

export function planSort(
  groups: PhotoGroup[],
  marks: Record<string, CullMark>,
  rules: SortRules,
): PlannedGroupAction[] {
  return groups.map((group) => {
    const mark = marks[group.base];
    let destFolder: string | null = null;
    if (mark) {
      if (mark.flag === "reject") {
        destFolder = rules.moveRejects ? rules.rejectsFolder : null;
      } else if ((rules.selectPicks && mark.flag === "pick") || mark.rating >= rules.minSelectRating) {
        destFolder = rules.selectsFolder;
      } else if (rules.moveUnratedToMaybe) {
        destFolder = rules.maybeFolder;
      }
    } else if (rules.moveUnratedToMaybe) {
      destFolder = rules.maybeFolder;
    }

    const hasMarkData = mark && (mark.rating > 0 || mark.flag === "reject" || !!mark.color);
    const writeXmpName = rules.writeXmp && group.rawName && hasMarkData ? (group.xmpName ?? `${group.displayName}.xmp`) : undefined;
    return { group, mark, destFolder, writeXmpName };
  });
}

export interface MoveRecord {
  from: string; // "" for root, or subfolder name
  to: string;
  name: string;
}

export interface CullLog {
  version: 1;
  timestamp: number;
  moves: MoveRecord[];
}

/** Minimal directory handle interface so both real FS Access API and test mocks work cleanly. */
export interface DirLike {
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirLike>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string): Promise<void>;
}

export interface FileHandleLike {
  name: string;
  getFile(): Promise<Blob>;
  createWritable(): Promise<{ write(data: any): Promise<void>; close(): Promise<void> }>;
  move?: (destDir: DirLike, newName?: string) => Promise<void>;
}

async function fileExists(dir: DirLike, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function moveFileSafe(srcDir: DirLike, destDir: DirLike, name: string): Promise<"moved" | "skipped"> {
  if (await fileExists(destDir, name)) return "skipped";
  const srcHandle = await srcDir.getFileHandle(name);
  if (typeof srcHandle.move === "function") {
    try {
      await srcHandle.move(destDir, name);
      return "moved";
    } catch {
      // Fall through to verified copy-then-remove
    }
  }
  const srcBlob = await srcHandle.getFile();
  const destHandle = await destDir.getFileHandle(name, { create: true });
  const writable = await destHandle.createWritable();
  await writable.write(srcBlob);
  await writable.close();
  // Verify written size before removing original
  const destBlob = await destHandle.getFile();
  if (destBlob.size !== srcBlob.size) {
    throw new Error(`Size mismatch while copying ${name} (${destBlob.size} vs ${srcBlob.size})`);
  }
  await srcDir.removeEntry(name);
  return "moved";
}

export interface SortReport {
  moved: number;
  xmpWritten: number;
  skipped: string[];
  errors: string[];
}

export async function executeSort(
  rootDir: DirLike,
  actions: PlannedGroupAction[],
  onProgress?: (done: number, total: number) => void,
): Promise<SortReport> {
  const report: SortReport = { moved: 0, xmpWritten: 0, skipped: [], errors: [] };
  const moves: MoveRecord[] = [];
  const subdirs = new Map<string, DirLike>();

  const getSubdir = async (name: string) => {
    let d = subdirs.get(name);
    if (!d) {
      d = await rootDir.getDirectoryHandle(name, { create: true });
      subdirs.set(name, d);
    }
    return d;
  };

  let done = 0;
  for (const act of actions) {
    try {
      const targetDir = act.destFolder ? await getSubdir(act.destFolder) : rootDir;
      const filesToMove = [...act.group.files];

      // 1. Write/update XMP sidecar (if RAW + mark)
      if (act.writeXmpName && act.mark) {
        const fields = markToXmpFields(act.mark);
        let xml: string;
        if (act.group.xmpName) {
          try {
            const existingH = await rootDir.getFileHandle(act.group.xmpName);
            const existingTxt = await (await existingH.getFile()).text();
            xml = mergeXmp(existingTxt, fields);
          } catch {
            xml = buildXmp(fields);
          }
        } else {
          xml = buildXmp(fields);
        }
        const xmpTargetDir = targetDir;
        const xmpH = await xmpTargetDir.getFileHandle(act.writeXmpName, { create: true });
        const w = await xmpH.createWritable();
        await w.write(xml);
        await w.close();
        report.xmpWritten++;

        // If we wrote the updated XMP directly into targetDir and there was an old XMP in rootDir, remove old XMP
        if (act.destFolder && act.group.xmpName) {
          const idx = filesToMove.indexOf(act.group.xmpName);
          if (idx >= 0) filesToMove.splice(idx, 1);
          if (act.group.xmpName === act.writeXmpName) {
            await rootDir.removeEntry(act.group.xmpName);
            moves.push({ from: "", to: act.destFolder, name: act.writeXmpName });
          }
        }
      }

      // 2. Move all files in the group if destFolder is set
      if (act.destFolder) {
        for (const fname of filesToMove) {
          const status = await moveFileSafe(rootDir, targetDir, fname);
          if (status === "moved") {
            report.moved++;
            moves.push({ from: "", to: act.destFolder, name: fname });
          } else {
            report.skipped.push(`${act.destFolder}/${fname}`);
          }
        }
      }
    } catch (e: any) {
      report.errors.push(`${act.group.displayName}: ${e?.message ?? e}`);
    }
    onProgress?.(++done, actions.length);
  }

  // Write undo log if any moves occurred
  if (moves.length > 0) {
    const log: CullLog = { version: 1, timestamp: Date.now(), moves };
    const logH = await rootDir.getFileHandle(CULL_LOG_NAME, { create: true });
    const w = await logH.createWritable();
    await w.write(JSON.stringify(log, null, 2));
    await w.close();
  }

  return report;
}

export async function undoLastSort(rootDir: DirLike): Promise<{ restored: number; errors: string[] }> {
  const logH = await rootDir.getFileHandle(CULL_LOG_NAME);
  const log: CullLog = JSON.parse(await (await logH.getFile()).text());
  let restored = 0;
  const errors: string[] = [];

  for (const m of [...log.moves].reverse()) {
    try {
      const fromDir = m.to ? await rootDir.getDirectoryHandle(m.to) : rootDir;
      const toDir = m.from ? await rootDir.getDirectoryHandle(m.from, { create: true }) : rootDir;
      const res = await moveFileSafe(fromDir, toDir, m.name);
      if (res === "moved") restored++;
    } catch (e: any) {
      errors.push(`${m.to}/${m.name}: ${e?.message ?? e}`);
    }
  }
  await rootDir.removeEntry(CULL_LOG_NAME);
  return { restored, errors };
}
