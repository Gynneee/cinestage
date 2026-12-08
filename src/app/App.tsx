import { Suspense, lazy, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../store/db";
import { navigate, useRoute, type ModuleId } from "./router";
import { moduleLoaders } from "./moduleLoaders";
import { MobileBottomNav, Sidebar } from "./Sidebar";
import { Home } from "./Home";
import { Toasts } from "./Toasts";
import { ErrorBoundary } from "../components/ErrorBoundary";
import type { Project } from "../types";

const modules: Record<ModuleId, React.LazyExoticComponent<React.ComponentType<{ project: Project }>>> = {
  whiteboard: lazy(moduleLoaders.whiteboard),
  shots: lazy(moduleLoaders.shots),
  storyboard: lazy(moduleLoaders.storyboard),
  lighting: lazy(moduleLoaders.lighting),
  sun: lazy(moduleLoaders.sun),
  weather: lazy(moduleLoaders.weather),
  cull: lazy(moduleLoaders.cull),
};

const KEEP_ALIVE: ModuleId[] = ["lighting"]; // heavy 3D iframe: keep mounted once opened

export function App() {
  const route = useRoute();
  const project = useLiveQuery(
    () => (route.projectId ? db.projects.get(route.projectId) : undefined),
    [route.projectId],
  );
  const [visited, setVisited] = useState<Set<ModuleId>>(new Set());

  useEffect(() => {
    if (route.module && KEEP_ALIVE.includes(route.module) && !visited.has(route.module)) {
      setVisited(new Set(visited).add(route.module));
    }
  }, [route.module]);

  useEffect(() => {
    document.title = project ? `${project.name} · CineStage` : "CineStage";
  }, [project?.name]);

  // project id in url but deleted / missing
  useEffect(() => {
    if (route.projectId && project === undefined) {
      const t = setTimeout(async () => {
        if (!(await db.projects.get(route.projectId!))) navigate({});
      }, 300);
      return () => clearTimeout(t);
    }
  }, [route.projectId, project]);

  if (!route.projectId || !project) {
    return (
      <ErrorBoundary label="CineStage">
        <Home />
        <Toasts />
      </ErrorBoundary>
    );
  }

  const active: ModuleId = route.module && route.module in modules ? route.module : "shots";
  const Active = modules[active];

  return (
    <ErrorBoundary label="CineStage">
      <div className="flex h-full flex-col overflow-hidden bg-bg md:flex-row">
        <Sidebar project={project} active={active} />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {KEEP_ALIVE.filter((m) => visited.has(m) || m === active).map((m) => {
            const M = modules[m];
            return (
              <div key={m} className="absolute inset-0" style={{ display: m === active ? "block" : "none" }}>
                <ErrorBoundary label={m} resetKey={`${m}-${project.id}`}>
                  <Suspense fallback={<ModuleSkeleton />}>
                    <M project={project} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            );
          })}
          {!KEEP_ALIVE.includes(active) && (
            <div key={`${active}-${project.id}`} className="absolute inset-0">
              <ErrorBoundary label={active} resetKey={`${active}-${project.id}`}>
                <Suspense fallback={<ModuleSkeleton />}>
                  <Active project={project} />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}
        </main>
        <MobileBottomNav project={project} active={active} />
        <Toasts />
      </div>
    </ErrorBoundary>
  );
}

/** Calm structural skeleton instead of a jarring blank spinner while a lazy chunk finishes loading. */
function ModuleSkeleton() {
  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
        <div className="h-7 w-24 animate-pulse rounded-lg bg-fill" />
        <div className="h-7 w-32 animate-pulse rounded-lg bg-fill/70" />
        <div className="ml-auto h-7 w-20 animate-pulse rounded-lg bg-fill/70" />
      </div>
      <div className="grid flex-1 grid-cols-3 gap-4 p-4">
        <div className="h-44 animate-pulse rounded-xl bg-card/80" />
        <div className="h-44 animate-pulse rounded-xl bg-card/60" />
        <div className="h-44 animate-pulse rounded-xl bg-card/40" />
      </div>
    </div>
  );
}
