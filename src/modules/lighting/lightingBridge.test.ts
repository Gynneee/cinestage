import { describe, expect, it } from "vitest";
import { itemCount, LUXPLOT_KEY, normalizeDoc, readCurrentDoc, toLuxplotFile } from "./lightingBridge";

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

describe("lightingBridge", () => {
  const doc = { items: [{ id: "a", kind: "softbox" }, { id: "b", kind: "fresnel" }], env: "cyc" };

  it("round-trips a doc through the simulator's storage slot", () => {
    const s = new MemStorage();
    expect(readCurrentDoc(s)).toBeNull();
    s.setItem(LUXPLOT_KEY, JSON.stringify(doc));
    expect(readCurrentDoc(s)).toEqual(doc);
  });

  it("returns null for corrupted storage", () => {
    const s = new MemStorage();
    s.setItem(LUXPLOT_KEY, "{not json");
    expect(readCurrentDoc(s)).toBeNull();
  });

  it("unwraps exported lighting-scene.json files and passes bare docs through", () => {
    expect(normalizeDoc(toLuxplotFile(doc))).toEqual(doc);
    expect(normalizeDoc(doc)).toEqual(doc);
  });

  it("counts items", () => {
    expect(itemCount(doc)).toBe(2);
    expect(itemCount(null)).toBe(0);
  });
});
