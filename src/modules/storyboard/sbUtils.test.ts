import { describe, expect, it } from "vitest";
import { normalizePoint, reorderList, strokeHitTest, strokeToSvgPath } from "./sbUtils";
import type { Stroke } from "../../types";

describe("storyboard utilities", () => {
  it("normalizes and clamps coordinates into 0..1", () => {
    expect(normalizePoint(200, 100, 400, 200, 0.7)).toEqual([0.5, 0.5, 0.7]);
    expect(normalizePoint(-10, 999, 400, 200, 0)).toEqual([0, 1, 0.5]);
  });

  it("detects eraser hits on freehand strokes and arrows", () => {
    const pen: Stroke = {
      tool: "pen",
      color: "#fff",
      size: 6,
      points: [
        [0.1, 0.5, 0.5],
        [0.9, 0.5, 0.5],
      ],
    };
    expect(strokeHitTest(pen, 0.5, 0.51, 0.03)).toBe(true);
    expect(strokeHitTest(pen, 0.5, 0.8, 0.03)).toBe(false);

    const arrow: Stroke = {
      tool: "arrow",
      color: "#f2ab84",
      size: 6,
      points: [
        [0.2, 0.2, 0.5],
        [0.8, 0.8, 0.5],
      ],
    };
    expect(strokeHitTest(arrow, 0.5, 0.5, 0.03)).toBe(true);
    expect(strokeHitTest(arrow, 0.2, 0.8, 0.03)).toBe(false);
  });

  it("generates non-empty SVG path from stroke", () => {
    const stroke: Stroke = {
      tool: "pen",
      color: "#fff",
      size: 6,
      points: [
        [0.1, 0.1, 0.5],
        [0.5, 0.5, 0.6],
        [0.8, 0.2, 0.5],
      ],
    };
    const path = strokeToSvgPath(stroke, 800, 450);
    expect(path.startsWith("M")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);
  });

  it("reorders frame lists immutably", () => {
    const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(reorderList(list, "c", "a").map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(reorderList(list, "a", "a").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
