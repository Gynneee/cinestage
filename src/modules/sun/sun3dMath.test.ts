import { describe, expect, it } from "vitest";
import { buildingShadowPolygon, pointInPolygon, projectShadowPoint, sunVector } from "./sun3dMath";

describe("sun3dMath", () => {
  it("computes unit sun vectors matching compass bearings", () => {
    // Sun due East (90°) at 0° altitude -> (+1, 0, 0)
    const east = sunVector(0, 90);
    expect(east.x).toBeCloseTo(1, 5);
    expect(east.y).toBeCloseTo(0, 5);
    expect(east.z).toBeCloseTo(0, 5);

    // Sun due South (180°) at 45° altitude -> (0, -0.707, 0.707)
    const south45 = sunVector(45, 180);
    expect(south45.x).toBeCloseTo(0, 5);
    expect(south45.y).toBeCloseTo(-Math.SQRT1_2, 4);
    expect(south45.z).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it("projects building shadows opposite the sun direction with correct length", () => {
    // Sun in the East (90°) at 45° altitude -> 10m tall point at origin casts shadow 10m West (-10, 0)
    const sh = projectShadowPoint({ x: 0, y: 0 }, 10, 45, 90);
    expect(sh).not.toBeNull();
    expect(sh!.x).toBeCloseTo(-10, 3);
    expect(sh!.y).toBeCloseTo(0, 3);

    // Below horizon -> no shadow
    expect(projectShadowPoint({ x: 0, y: 0 }, 10, -2, 90)).toBeNull();
  });

  it("detects when center subject stands inside a building's cast shadow", () => {
    // Building on the East side (x=8..14, y=-4..4, height=15m)
    const bldg = [
      { x: 8, y: -4 },
      { x: 14, y: -4 },
      { x: 14, y: 4 },
      { x: 8, y: 4 },
    ];
    // Morning sun from East (90°) at 30° altitude -> shadow stretches ~26m West, covering origin (0,0)!
    const morningShadow = buildingShadowPolygon(bldg, 15, 30, 90)!;
    expect(pointInPolygon({ x: 0, y: 0 }, morningShadow)).toBe(true);

    // Afternoon sun from West (270°) at 30° altitude -> shadow falls East, origin (0,0) is in direct sun!
    const afternoonShadow = buildingShadowPolygon(bldg, 15, 30, 270)!;
    expect(pointInPolygon({ x: 0, y: 0 }, afternoonShadow)).toBe(false);
  });
});
