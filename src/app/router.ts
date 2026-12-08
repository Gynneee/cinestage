import { useSyncExternalStore } from "react";

export type ModuleId =
  | "whiteboard"
  | "shots"
  | "storyboard"
  | "lighting"
  | "sun"
  | "weather"
  | "cull";

export interface Route {
  projectId?: string;
  module?: ModuleId;
}

export function parseHash(hash = location.hash): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "p" && parts[1]) {
    return { projectId: decodeURIComponent(parts[1]), module: (parts[2] as ModuleId) || "shots" };
  }
  return {};
}

export function navigate(r: Route) {
  location.hash = r.projectId ? `#/p/${encodeURIComponent(r.projectId)}/${r.module ?? "shots"}` : "#/";
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseHash(hash);
}
