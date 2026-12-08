import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertSafeName, NodeDir } from "./localFsPlugin";
import {
  CULL_LOG_NAME,
  DEFAULT_SORT_RULES,
  executeSort,
  groupFilenames,
  planSort,
  undoLastSort,
} from "../src/modules/cull/sorter";

describe("localFsPlugin NodeDir adapter", () => {
  it("blocks path traversal and slashes in filenames", () => {
    expect(assertSafeName("IMG_001.ARW")).toBe("IMG_001.ARW");
    expect(() => assertSafeName("../secret.txt")).toThrow();
    expect(() => assertSafeName("sub/file.jpg")).toThrow();
    expect(() => assertSafeName("sub\\file.jpg")).toThrow();
    expect(() => assertSafeName("..")).toThrow();
  });

  it("sorts real files on disk into Selects/ and Rejects/, writes XMP, and cleanly undoes", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "cinestage-cull-"));
    try {
      await fs.writeFile(path.join(tmp, "DSC0001.ARW"), "raw1");
      await fs.writeFile(path.join(tmp, "DSC0001.JPG"), "jpg1");
      await fs.writeFile(path.join(tmp, "DSC0002.ARW"), "raw2");
      await fs.writeFile(path.join(tmp, "DSC0003.JPG"), "jpg3");

      const dir = new NodeDir(tmp);
      const groups = groupFilenames(await fs.readdir(tmp));
      const marks = {
        dsc0001: { rating: 5 as const, flag: "pick" as const, color: "Green" as const },
        dsc0002: { rating: 0 as const, flag: "reject" as const },
      };
      const actions = planSort(groups, marks, DEFAULT_SORT_RULES);
      const report = await executeSort(dir, actions);

      expect(report.errors).toEqual([]);
      expect(report.moved).toBe(3);
      expect(report.xmpWritten).toBe(2);

      const selects = await fs.readdir(path.join(tmp, "Selects"));
      expect(selects.sort()).toEqual(["DSC0001.ARW", "DSC0001.JPG", "DSC0001.xmp"]);
      const xmpText = await fs.readFile(path.join(tmp, "Selects", "DSC0001.xmp"), "utf8");
      expect(xmpText).toContain('xmp:Rating="5"');
      expect(xmpText).toContain('xmp:Label="Green"');

      const rejects = await fs.readdir(path.join(tmp, "Rejects"));
      expect(rejects.sort()).toEqual(["DSC0002.ARW", "DSC0002.xmp"]);

      const rootAfterSort = await fs.readdir(tmp);
      expect(rootAfterSort).toContain("DSC0003.JPG");
      expect(rootAfterSort).toContain(CULL_LOG_NAME);

      // Undo restores all moved files back to root
      const undo = await undoLastSort(dir);
      expect(undo.errors).toEqual([]);
      expect(undo.restored).toBe(3);

      const rootAfterUndo = await fs.readdir(tmp);
      expect(rootAfterUndo).toContain("DSC0001.ARW");
      expect(rootAfterUndo).toContain("DSC0001.JPG");
      expect(rootAfterUndo).toContain("DSC0002.ARW");
      expect(rootAfterUndo).not.toContain(CULL_LOG_NAME);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
