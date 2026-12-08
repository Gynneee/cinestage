import { describe, expect, it } from "vitest";
import { atLocal, compass, daylightKelvin, phaseForAltitude, shadowLength, sunPosition, sunTimes } from "./sun";

describe("sun calculations", () => {
  it("computes London summer solstice sunrise/sunset within ±3 min", () => {
    // 2024-06-21 London (51.5074, -0.1278) -> sunrise ~03:43 UTC, sunset ~20:21 UTC
    const date = new Date(Date.UTC(2024, 5, 21, 12, 0, 0));
    const t = sunTimes(date, 51.5074, -0.1278);
    expect(t.sunrise).toBeDefined();
    expect(t.sunset).toBeDefined();
    const srMins = t.sunrise!.getUTCHours() * 60 + t.sunrise!.getUTCMinutes();
    const ssMins = t.sunset!.getUTCHours() * 60 + t.sunset!.getUTCMinutes();
    expect(Math.abs(srMins - (3 * 60 + 43))).toBeLessThanOrEqual(3);
    expect(Math.abs(ssMins - (20 * 60 + 21))).toBeLessThanOrEqual(3);
  });

  it("puts the sun due south (~180°) at solar noon in northern mid-latitudes", () => {
    const date = new Date(Date.UTC(2024, 5, 21, 12, 0, 0));
    const t = sunTimes(date, 51.5074, -0.1278);
    const noonPos = sunPosition(t.solarNoon!, 51.5074, -0.1278);
    expect(Math.abs(noonPos.azimuth - 180)).toBeLessThan(1.5);
    expect(noonPos.altitude).toBeGreaterThan(60);
  });

  it("matches equinox noon altitude near 90 - |lat|", () => {
    // Jakarta (-6.2, 106.8) near March 20 equinox
    const date = new Date(Date.UTC(2024, 2, 20, 5, 0, 0));
    const t = sunTimes(date, -6.2, 106.8);
    const noonPos = sunPosition(t.solarNoon!, -6.2, 106.8);
    expect(Math.abs(noonPos.altitude - (90 - 6.2))).toBeLessThan(1.5);
  });

  it("classifies light phases and shadow lengths accurately", () => {
    expect(phaseForAltitude(10)).toBe("day");
    expect(phaseForAltitude(3)).toBe("golden");
    expect(phaseForAltitude(-5)).toBe("blue");
    expect(phaseForAltitude(-20)).toBe("night");

    expect(shadowLength(1, 45)).toBeCloseTo(1, 2);
    expect(shadowLength(1.8, -2)).toBe(Infinity);

    expect(compass(0)).toBe("N");
    expect(compass(90)).toBe("E");
    expect(compass(180)).toBe("S");
    expect(compass(270)).toBe("W");

    expect(daylightKelvin(3)).toBeGreaterThan(2500);
    expect(daylightKelvin(45)).toBeGreaterThan(5200);
  });

  it("parses local HH:MM strings", () => {
    const d = atLocal("2025-07-10", "17:45");
    expect(d).toBeDefined();
    expect(d!.getHours()).toBe(17);
    expect(d!.getMinutes()).toBe(45);
    expect(atLocal("2025-07-10", "bad")).toBeUndefined();
  });
});
