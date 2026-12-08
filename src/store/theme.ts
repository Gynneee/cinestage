import { create } from "zustand";

export type ThemeId = "studio" | "pro" | "sims" | "daylight" | "noir";
export type FontId = "lexend" | "inter" | "nunito" | "space" | "mono";

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  mode: "dark" | "light";
  swatches: [string, string, string]; // bg, card, accent
  suggestedFont?: FontId;
}

export const THEMES: ThemeMeta[] = [
  {
    id: "studio",
    name: "Studio Dark",
    tagline: "Warm peach on dark slate — matches CineStudio",
    mode: "dark",
    swatches: ["#15161b", "#1e2028", "#f2ab84"],
    suggestedFont: "lexend",
  },
  {
    id: "pro",
    name: "Professional",
    tagline: "Neutral DaVinci / Lightroom dark with crisp blue focus",
    mode: "dark",
    swatches: ["#101216", "#181b21", "#4ea8ff"],
    suggestedFont: "inter",
  },
  {
    id: "sims",
    name: "The Sims Plumbob",
    tagline: "Playful Sims-inspired bright UI with emerald plumbob green",
    mode: "light",
    swatches: ["#eaf4fc", "#ffffff", "#22c55e"],
    suggestedFont: "nunito",
  },
  {
    id: "daylight",
    name: "Daylight Pro",
    tagline: "High-contrast light studio theme for bright outdoor shoots",
    mode: "light",
    swatches: ["#f3f4f6", "#ffffff", "#d96b38"],
    suggestedFont: "inter",
  },
  {
    id: "noir",
    name: "Cinema Noir",
    tagline: "OLED set-safe black with warm tungsten amber",
    mode: "dark",
    swatches: ["#09090b", "#141418", "#f59e0b"],
    suggestedFont: "space",
  },
];

export interface FontMeta {
  id: FontId;
  name: string;
  family: string;
  sample: string;
}

export const FONTS: FontMeta[] = [
  { id: "lexend", name: "Lexend", family: '"Lexend", system-ui, sans-serif', sample: "Clean studio default" },
  { id: "inter", name: "Inter", family: '"Inter", system-ui, sans-serif', sample: "Crisp pro workstation" },
  { id: "nunito", name: "Nunito", family: '"Nunito", system-ui, sans-serif', sample: "Friendly & rounded (Sims vibe)" },
  { id: "space", name: "Space Grotesk", family: '"Space Grotesk", system-ui, sans-serif', sample: "Modern creative director" },
  { id: "mono", name: "JetBrains Mono", family: '"JetBrains Mono", ui-monospace, monospace', sample: "Technical call-sheet / DIT" },
];

const THEME_KEY = "cinestage:theme";
const FONT_KEY = "cinestage:font";

function readInitialTheme(): ThemeId {
  try {
    const v = localStorage.getItem(THEME_KEY) as ThemeId | null;
    if (v && THEMES.some((t) => t.id === v)) return v;
  } catch {}
  return "studio";
}

function readInitialFont(): FontId {
  try {
    const v = localStorage.getItem(FONT_KEY) as FontId | null;
    if (v && FONTS.some((f) => f.id === v)) return v;
  } catch {}
  return "lexend";
}

export function applyAppearance(theme: ThemeId, font: FontId) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  const f = FONTS.find((x) => x.id === font) ?? FONTS[0];
  root.style.setProperty("--font-sans", f.family);
  const meta = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  root.style.colorScheme = meta.mode;
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) themeColorMeta.setAttribute("content", meta.swatches[0]);
}

interface ThemeStore {
  theme: ThemeId;
  font: FontId;
  setTheme: (theme: ThemeId, adoptSuggestedFont?: boolean) => void;
  setFont: (font: FontId) => void;
}

export const useTheme = create<ThemeStore>((set, get) => {
  const initialTheme = readInitialTheme();
  const initialFont = readInitialFont();
  applyAppearance(initialTheme, initialFont);

  return {
    theme: initialTheme,
    font: initialFont,
    setTheme: (theme, adoptSuggestedFont = false) => {
      const meta = THEMES.find((t) => t.id === theme);
      const nextFont = adoptSuggestedFont && meta?.suggestedFont ? meta.suggestedFont : get().font;
      try {
        localStorage.setItem(THEME_KEY, theme);
        localStorage.setItem(FONT_KEY, nextFont);
      } catch {}
      applyAppearance(theme, nextFont);
      set({ theme, font: nextFont });
    },
    setFont: (font) => {
      try {
        localStorage.setItem(FONT_KEY, font);
      } catch {}
      applyAppearance(get().theme, font);
      set({ font });
    },
  };
});

export function isLightTheme(theme: ThemeId): boolean {
  return THEMES.find((t) => t.id === theme)?.mode === "light";
}
