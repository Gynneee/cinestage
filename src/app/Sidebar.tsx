import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Aperture,
  ChevronLeft,
  Clapperboard,
  CloudSun,
  Images,
  LayoutList,
  Lightbulb,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Settings2,
  Sun,
  X,
} from "lucide-react";
import { navigate, type ModuleId } from "./router";
import { prefetchModule } from "./moduleLoaders";
import { onLiquidMove } from "../lib/liquid";
import type { Project } from "../types";
import { ProjectSettings } from "./ProjectSettings";
import { ThemePickerModal } from "../components/ThemePicker";

export const NAV_GROUPS: { title: string; items: { id: ModuleId; label: string; short: string; icon: React.ElementType }[] }[] = [
  {
    title: "Plan",
    items: [
      { id: "whiteboard", label: "Whiteboard", short: "Board", icon: PenTool },
      { id: "shots", label: "Shot list", short: "Shots", icon: LayoutList },
      { id: "storyboard", label: "Storyboard", short: "Story", icon: Clapperboard },
    ],
  },
  {
    title: "Light & Scout",
    items: [
      { id: "lighting", label: "CineStudio", short: "Studio", icon: Lightbulb },
      { id: "sun", label: "Sun & Light", short: "Sun", icon: Sun },
      { id: "weather", label: "Weather", short: "Weather", icon: CloudSun },
    ],
  },
  {
    title: "Post",
    items: [{ id: "cull", label: "Cull photos", short: "Cull", icon: Images }],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
const COLLAPSE_KEY = "cinestage:sidebar-collapsed";

export function Sidebar({ project, active }: { project: Project; active: ModuleId }) {
  const [settings, setSettings] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  // Close mobile drawer on route change or Escape
  useEffect(() => {
    setMobileOpen(false);
  }, [active, project.id]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<ModuleId, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ top: number; height: number; ready: boolean }>({
    top: 0,
    height: 32,
    ready: false,
  });

  // Smooth gliding active indicator pill (re-measures on tab change or collapse toggle)
  useLayoutEffect(() => {
    const el = itemRefs.current[active];
    const container = listRef.current;
    if (!el || !container) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    setIndicator({
      top: eRect.top - cRect.top + container.scrollTop,
      height: eRect.height,
      ready: true,
    });
  }, [active, collapsed]);

  const activeMeta = ALL_NAV_ITEMS.find((x) => x.id === active);

  const renderNavBody = (isCollapsed: boolean, forMobile = false) => (
    <>
      <div
        className={`flex h-12 shrink-0 items-center border-b border-line px-2 ${
          isCollapsed ? "justify-center" : "gap-1"
        }`}
      >
        <button
          className="btn btn-ghost btn-icon shrink-0"
          title="All projects"
          aria-label="All projects"
          onClick={() => navigate({})}
        >
          <ChevronLeft size={16} />
        </button>
        {!isCollapsed && (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{project.name}</div>
              <div className="truncate text-[11px] text-dim">
                {[project.date, project.location?.label].filter(Boolean).join(" · ") || "No date / location"}
              </div>
            </div>
            <button
              className="btn btn-ghost btn-icon shrink-0"
              title="Project settings"
              aria-label="Project settings"
              onClick={() => setSettings(true)}
            >
              <Settings2 size={15} />
            </button>
            {forMobile && (
              <button
                className="btn btn-ghost btn-icon shrink-0"
                title="Close menu"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
              >
                <X size={16} />
              </button>
            )}
          </>
        )}
      </div>

      <div ref={forMobile ? undefined : listRef} className="relative flex-1 overflow-y-auto p-2">
        {!forMobile && indicator.ready && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-2 right-2 top-0 rounded-lg bg-tint backdrop-blur-md"
            style={{
              height: indicator.height,
              transform: `translateY(${indicator.top}px)`,
              transition: "transform 220ms var(--ease-out), height 180ms var(--ease-out)",
            }}
          />
        )}

        {NAV_GROUPS.map((g, gi) => (
          <div key={g.title} className="mb-3">
            {!isCollapsed ? (
              <div className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-dim/70">
                {g.title}
              </div>
            ) : (
              gi > 0 && <div className="mx-1.5 my-2 h-px bg-line/70" />
            )}

            {g.items.map((it) => {
              const on = it.id === active;
              const Icon = it.icon;
              return (
                <button
                  key={it.id}
                  ref={
                    forMobile
                      ? undefined
                      : (node) => {
                          itemRefs.current[it.id] = node;
                        }
                  }
                  onClick={() => {
                    navigate({ projectId: project.id, module: it.id });
                    if (forMobile) setMobileOpen(false);
                  }}
                  onPointerEnter={() => prefetchModule(it.id)}
                  onFocus={() => prefetchModule(it.id)}
                  onPointerMove={onLiquidMove}
                  title={isCollapsed ? it.label : undefined}
                  aria-label={isCollapsed ? it.label : undefined}
                  aria-current={on ? "page" : undefined}
                  className={`group relative z-10 mb-0.5 flex h-8 w-full items-center rounded-lg text-left text-[13px] transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.97] ${
                    isCollapsed ? "justify-center px-0" : "gap-2.5 px-2"
                  } ${
                    on
                      ? forMobile
                        ? "bg-tint font-medium text-accent"
                        : "font-medium text-accent"
                      : "text-dim hover:bg-fill hover:text-ink"
                  }`}
                >
                  <Icon
                    size={16}
                    strokeWidth={on ? 2.2 : 1.8}
                    className="shrink-0 transition-transform duration-150 ease-out group-hover:scale-105"
                  />
                  {!isCollapsed && <span className="truncate">{it.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div
        className={`flex items-center border-t border-line p-2 text-[11px] text-dim ${
          isCollapsed ? "flex-col gap-1" : "justify-between px-3"
        }`}
      >
        {!isCollapsed && (
          <span className="flex items-center gap-2">
            <Aperture size={14} className="text-accent" /> CineStage
          </span>
        )}
        <div className={`flex items-center ${isCollapsed ? "flex-col gap-1" : "gap-1"}`}>
          <button
            className="btn btn-ghost btn-sm h-6 px-2 text-[11px]"
            onPointerMove={onLiquidMove}
            onClick={() => setThemeOpen(true)}
            title="Change theme & font"
            aria-label="Change theme & font"
          >
            <Palette size={12} />
            {!isCollapsed && <span>Theme</span>}
          </button>
          {!forMobile && (
            <button
              className="btn btn-ghost btn-icon btn-sm h-6 w-6"
              onClick={toggleCollapsed}
              title={isCollapsed ? "Expand sidebar" : "Minimize sidebar"}
              aria-label={isCollapsed ? "Expand sidebar" : "Minimize sidebar"}
            >
              {isCollapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
            </button>
          )}
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop & large tablet left sidebar (collapsible 212px <-> 58px) */}
      <nav
        aria-label="Workspace navigation"
        className="hidden shrink-0 flex-col border-r border-line bg-panel transition-[width] duration-200 ease-out md:flex"
        style={{ width: collapsed ? 58 : 212 }}
      >
        {renderNavBody(collapsed, false)}
      </nav>

      {/* Mobile & small tablet top header bar */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line bg-panel px-2.5 md:hidden">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            title="Open menu"
          >
            <Menu size={17} />
          </button>
          <span className="truncate text-[13px] font-semibold text-ink">{project.name}</span>
          {activeMeta && <span className="chip shrink-0 text-accent">{activeMeta.short}</span>}
        </div>
        <div className="flex items-center gap-1">
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={() => setThemeOpen(true)}
            aria-label="Theme & Font"
            title="Theme & Font"
          >
            <Palette size={15} />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={() => setSettings(true)}
            aria-label="Project settings"
            title="Project settings"
          >
            <Settings2 size={15} />
          </button>
        </div>
      </div>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[70] flex bg-black/55 backdrop-blur-[2px] md:hidden"
          onMouseDown={(e) => e.target === e.currentTarget && setMobileOpen(false)}
          style={{ animation: "modal-backdrop-in 160ms var(--ease-out)" }}
        >
          <nav
            aria-label="Mobile navigation"
            className="flex h-full w-[250px] max-w-[82vw] flex-col border-r border-line bg-panel shadow-2xl"
          >
            {renderNavBody(false, true)}
          </nav>
        </div>
      )}

      {settings && <ProjectSettings project={project} onClose={() => setSettings(false)} />}
      {themeOpen && <ThemePickerModal onClose={() => setThemeOpen(false)} />}
    </>
  );
}

/** Compact bottom navigation bar for mobile & small tablets (< md). */
export function MobileBottomNav({ project, active }: { project: Project; active: ModuleId }) {
  return (
    <nav
      aria-label="Quick mobile navigation"
      className="flex h-13 shrink-0 items-center justify-around border-t border-line bg-panel px-1 py-1 md:hidden"
    >
      {ALL_NAV_ITEMS.map((it) => {
        const on = it.id === active;
        const Icon = it.icon;
        return (
          <button
            key={it.id}
            onClick={() => navigate({ projectId: project.id, module: it.id })}
            onPointerEnter={() => prefetchModule(it.id)}
            aria-current={on ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium transition-colors active:scale-[0.95] ${
              on ? "bg-tint text-accent" : "text-dim hover:text-ink"
            }`}
          >
            <Icon size={16} strokeWidth={on ? 2.2 : 1.75} />
            <span className="truncate">{it.short}</span>
          </button>
        );
      })}
    </nav>
  );
}
