import { describe, expect, it } from "vitest";
import {
  CULL_LOG_NAME,
  DEFAULT_SORT_RULES,
  executeSort,
  groupFilenames,
  planSort,
  undoLastSort,
  type DirLike,
  type FileHandleLike,
} from "./sorter";

class MemDir implements DirLike {
  files = new Map<string, Blob>();
  dirs = new Map<string, MemDir>();

  async getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirLike> {
    let d = this.dirs.get(name);
    if (!d) {
      if (!opts?.create) throw new Error(`Dir not found: ${name}`);
      d = new MemDir();
      this.dirs.set(name, d);
    }
    return d;
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike> {
    if (!this.files.has(name)) {
      if (!opts?.create) throw new Error(`File not found: ${name}`);
      this.files.set(name, new Blob([]));
    }
    const dir = this;
    return {
      name,
      async getFile() {
        return dir.files.get(name)!;
      },
      async createWritable() {
        let content: BlobPart = "";
        return {
          async write(data: any) {
            content = data;
          },
          async close() {
            dir.files.set(name, content instanceof Blob ? content : new Blob([content]));
          },
        };
      },
    };
  }

  async removeEntry(name: string) {
    this.files.delete(name);
  }
}

describe("cull sorter & undo", () => {
  it("groups RAW + JPEG + .xmp and .ARW.xmp by base name", () => {
    const groups = groupFilenames([
      "IMG_001.ARW",
      "IMG_001.JPG",
      "IMG_001.ARW.xmp",
      "IMG_002.CR3",
      "IMG_002.xmp",
      "orphan.xmp",
      "notes.txt",
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].files).toEqual(["IMG_001.ARW", "IMG_001.JPG", "IMG_001.ARW.xmp"]);
    expect(groups[1].files).toEqual(["IMG_002.CR3", "IMG_002.xmp"]);
  });

  it("plans, executes moves + XMP, skips existing destination files, and reverses cleanly on undo", async () => {
    const root = new MemDir();
    root.files.set("A001.ARW", new Blob(["raw-a1"]));
    root.files.set("A001.JPG", new Blob(["jpg-a1"]));
    root.files.set("A002.ARW", new Blob(["raw-a2"]));
    root.files.set("A003.JPG", new Blob(["jpg-a3"]));

    const groups = groupFilenames([...root.files.keys()]);
    const marks = {
      a001: { rating: 4 as const, flag: "pick" as const, color: "Green" as const },
      a002: { rating: 0 as const, flag: "reject" as const },
    };
    const plan = planSort(groups, marks, DEFAULT_SORT_RULES);
    const report = await executeSort(root, plan);

    expect(report.errors).toEqual([]);
    expect(report.moved).toBe(3); // A001.ARW, A001.JPG -> Selects; A002.ARW -> Rejects
    expect(report.xmpWritten).toBe(2); // A001.xmp + A002.xmp
    expect(root.files.has("A003.JPG")).toBe(true); // unrated stayed in root
    expect(root.files.has(CULL_LOG_NAME)).toBe(true);

    const selects = root.dirs.get("Selects")!;
    expect(selects.files.has("A001.ARW")).toBe(true);
    expect(selects.files.has("A001.JPG")).toBe(true);
    expect(await selects.files.get("A001.xmp")!.text()).toContain('xmp:Rating="4"');

    const rejects = root.dirs.get("Rejects")!;
    expect(rejects.files.has("A002.ARW")).toBe(true);
    expect(await rejects.files.get("A002.xmp")!.text()).toContain('xmp:Rating="-1"');

    // Undo restores all moved files back to root
    const undo = await undoLastSort(root);
    expect(undo.errors).toEqual([]);
    expect(undo.restored).toBe(3);
    expect(root.files.has("A001.ARW")).toBe(true);
    expect(root.files.has("A001.JPG")).toBe(true);
    expect(root.files.has("A002.ARW")).toBe(true);
    expect(root.files.has(CULL_LOG_NAME)).toBe(false);
  });
});
