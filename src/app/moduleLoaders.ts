import type { ComponentType } from "react";
import type { ModuleId } from "./router";
import type { Project } from "../types";

export const moduleLoaders: Record<ModuleId, () => Promise<{ default: ComponentType<{ project: Project }> }>> = {
  whiteboard: () => import("../modules/whiteboard/Whiteboard"),
  shots: () => import("../modules/shotlist/ShotList"),
  storyboard: () => import("../modules/storyboard/Storyboard"),
  lighting: () => import("../modules/lighting/LightingModule"),
  sun: () => import("../modules/sun/SunModule"),
  weather: () => import("../modules/weather/WeatherModule"),
  cull: () => import("../modules/cull/CullModule"),
};

const prefetched = new Set<ModuleId>();

/** Warm up a lazy module chunk on sidebar hover/focus so switching feels instant. */
export function prefetchModule(id: ModuleId) {
  if (prefetched.has(id)) return;
  prefetched.add(id);
  moduleLoaders[id]().catch(() => {
    prefetched.delete(id);
  });
}
