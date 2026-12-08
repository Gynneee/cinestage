import { describe, expect, it } from "vitest";
import { evaluateShootWeather, getNoaaNexradFrames, parseOpenMeteo, wmoLabel, type HourlyWeather } from "./weather";

describe("weather & shoot evaluation", () => {
  const baseHour: HourlyWeather = {
    time: "2026-12-08T17:00",
    temp: 28,
    feelsLike: 30,
    humidity: 68,
    dewPoint: 21,
    precipProb: 10,
    precipMm: 0,
    weatherCode: 2,
    cloudTotal: 45,
    cloudLow: 15,
    cloudMid: 30,
    cloudHigh: 50,
    visibilityM: 18000,
    windKmh: 12,
    gustKmh: 18,
    windDir: 240,
    uv: 2,
    pressure: 1011,
  };

  it("identifies vibrant sunset skies, soft overcast, and rain risk", () => {
    const vibrant = evaluateShootWeather(baseHour);
    expect(vibrant.skyQuality.label).toBe("Vibrant sunset sky");
    expect(vibrant.windSafety.tone).toBe("good");
    expect(vibrant.rainAlert.active).toBe(false);
    expect(vibrant.fogRisk).toBe(false);

    const rainy = evaluateShootWeather({ ...baseHour, precipProb: 85, precipMm: 3.4, weatherCode: 63, gustKmh: 44 });
    expect(rainy.skyQuality.tone).toBe("bad");
    expect(rainy.rainAlert.active).toBe(true);
    expect(rainy.windSafety.tone).toBe("bad");

    const foggy = evaluateShootWeather({ ...baseHour, temp: 20, dewPoint: 19 });
    expect(foggy.fogRisk).toBe(true);
  });

  it("parses Open-Meteo JSON and builds NOAA NEXRAD frames", () => {
    const parsed = parseOpenMeteo({
      timezone: "Asia/Jakarta",
      current: { temperature_2m: 29, weather_code: 1, wind_speed_10m: 10 },
      hourly: { time: ["2026-12-08T17:00"], temperature_2m: [28.5], weather_code: [2] },
      daily: { time: ["2026-12-08"], temperature_2m_max: [32], temperature_2m_min: [24], weather_code: [2] },
    });
    expect(parsed.hourly).toHaveLength(1);
    expect(parsed.daily).toHaveLength(1);
    expect(wmoLabel(95)).toBe("Thunderstorm");
    expect(getNoaaNexradFrames()).toHaveLength(7);
  });
});
