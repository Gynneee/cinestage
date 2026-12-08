# CineStage: Progress & Handoff Log

> Read this first when continuing in a new session.
> Full design plan: `C:\Users\daryl\.gemini\antigravity\brain\ab16734b-c6e7-4192-8678-116dd16d53e6\implementation_plan.md`
> (Copy it into this folder if that path is ever lost.)

Last updated: 2026-12-08 16:33 (+07)

---

## 1. What we're building

**CineStage** is a local-first, all-in-one photo and video web app. It runs in **Chrome/Edge on localhost**.

| Module | Folder | Purpose |
|---|---|---|
| Whiteboard | `src/modules/whiteboard/` | Excalidraw board per project |
| Shot list | `src/modules/shotlist/` | Notebook table + card view, shoot-day mode, CSV/PDF |
| Storyboard | `src/modules/storyboard/` | Sketch frames (perfect-freehand), captions, linked to shots |
| Lighting | `src/modules/lighting/` | Existing Luxplot simulator in an iframe (`/lighting/index.html`) + save/load setups per shot |
| Sun & Light | `src/modules/sun/` | suncalc: sun path chart, golden/blue hour timeline, Leaflet map, shadow calc |
| Cull photos | `src/modules/cull/` | File System Access API, embedded RAW JPEG previews, ratings, XMP sidecars, move to `Selects/` & `Rejects/` + undo |
| LUT preview | `src/modules/lut/` | WebGL2 `.cube` 3D LUT on video, built-in log→709, split compare |

### Decisions made (defaults, since the user approved without answering)
- **RAW:** support all common formats (ARW, CR2, CR3, NEF, RAF, ORF, RW2, DNG) via the embedded JPEG preview.
- **Log profiles:** built-in math transforms for S-Log3, C-Log3, V-Log and F-Log2, plus user `.cube` import.
- **Lightroom hand-off:** option (a), folders **and** XMP star ratings (`xmp:Rating`, reject = `-1`, `xmp:Label`).
- **Name:** CineStage.
- **Build order:** phases 1→6.
- **Safety:** never delete photos; only move inside the picked folder; log to `_cinestage-cull-log.json` for Undo.

### Stack
Vite 6 + React 18 + TypeScript + Tailwind 3, Zustand, Dexie (IndexedDB), lucide-react, @excalidraw/excalidraw, perfect-freehand, suncalc, leaflet, exifr, vite-plugin-pwa, Vitest.

### Key facts about the original simulator ("Luxplot Stage")
- It's a **compiled bundle** (React + Three.js + Tailwind) with no source. **Don't edit it.**
- It autosaves its scene to `localStorage["luxplot-stage-v1"]`.
- Its export JSON looks like `{ app: "luxplot-stage", version: 1, doc, monitor }`.
- Bridge idea: the iframe is same-origin, so read or write that key, then `iframe.contentWindow.location.reload()`.
- Theme vars copied from it: `--bg #15161b, --card #1e2028, --fill #2a2d37, --fill2 #383c49, --line #30333f, --ink #e6e3de, --dim #a2a2ae, --accent #f2ab84`. Font: Lexend.

---

## 2. Done so far ✅

**Phase 1 (scaffold + shell + Shot list + Lighting): complete ✅**

- [x] Backed up the original simulator: `_backup/luxplot-stage-original.html` (SHA256 `07642648…A89C`)
- [x] Copied the simulator to `public/lighting/index.html` (identical hash)
- [x] `index.html` **replaced** with the Vite entry (the original is safe in `_backup/`)
- [x] `package.json` (all dependencies listed); `npm install` **finished** (`node_modules` + `package-lock.json` present)
- [x] `vite.config.ts` (React + PWA plugin, vitest config), `tsconfig.json`, `tailwind.config.js`, `postcss.config.js`, `.gitignore`, `public/icon.svg`
- [x] `src/main.tsx`, `src/index.css` (theme vars + `.btn/.input/.card/.chip/.label/.kbd` classes)
- [x] `src/types.ts`: all data types (Project, Shot, LightingSetup, StoryFrame, Stroke, Board, LutRecord, CullMark, CullSession, ClipLutMemory)
- [x] `src/store/db.ts`: Dexie DB `cinestage` v1 + `uid()`, `kvGet/kvSet`, `deleteProject`
- [x] `src/store/ui.ts`: toast store (`toast(text, tone)`)
- [x] `src/app/router.ts`: hash router `#/p/<projectId>/<module>`; `navigate()`, `useRoute()`
- [x] `src/app/App.tsx`: lazy-loads the modules; keeps the Lighting iframe mounted once opened
- [x] `src/app/Sidebar.tsx`: groups Plan / Light / Post
- [x] `src/app/ProjectSettings.tsx`: name, date, lat/lng + GPS, notes, export, delete
- [x] `src/app/Home.tsx`: project list, new project, import
- [x] `src/app/Toasts.tsx`, `src/components/Modal.tsx`
- [x] `src/lib/projectIO.ts`: export/import `.cinestage.json` (imports as a new project with fresh ids)
- [x] `src/modules/lighting/`: `LightingModule.tsx`, `lightingBridge.ts`, `lightingBridge.test.ts` (4 tests passing)
- [x] `src/modules/shotlist/`: `ShotList.tsx` (table + cards, shoot-day mode, drag reorder, sun chips, lighting links) + `exportShotList.ts` (CSV + print/PDF call sheet)
- [x] `src/modules/sun/`: `sun.ts`, `sun.test.ts` (5 tests passing), `DayTimeline.tsx`, `SunPathChart.tsx`, `SunMap.tsx`, `SunModule.tsx` (Phase 2 complete ✅)
- [x] `src/modules/whiteboard/`: `Whiteboard.tsx` (Excalidraw dark board, autosave, send text to Shot list) (Phase 3 complete ✅)
- [x] `src/modules/storyboard/`: `Storyboard.tsx`, `FrameCanvas.tsx`, `sbUtils.ts`, `sbUtils.test.ts` (4 tests passing) (Phase 3 complete ✅)
- [x] `src/modules/cull/`: `CullModule.tsx`, `rawPreview.ts`, `xmp.ts`, `sorter.ts`, + 3 test files (8 tests passing) (Phase 4 complete ✅)
- [x] `src/modules/lut/`: `LutModule.tsx`, `cubeParser.ts`, `lutRenderer.ts`, `builtinLog.ts`, + 2 test files (5 tests passing) (Phase 5 complete ✅)
- [x] `vitest.config.ts` split from `vite.config.ts`; Tailwind RGB color channels configured for opacity modifiers
- [x] `npm run test` — **9 test files, 29/29 tests passing**
- [x] `npm run build` — `tsc -b && vite build` succeeded (0 errors, PWA manifest + service worker generated)
- [x] **Bug audit & fixes:** Cull filter auto-advance & index clamping + unrated count; LUT split-compare canvas alignment, frame step sync, & GPU idle-pause; Storyboard PDF background image rendering; Lighting keep-alive setup reload & project switch reset; Sun Leaflet `ResizeObserver` & shot-time deep link
- [x] **Lighting UX upgrade:** smooth 3D stage loading curtain (polls for canvas readiness before fading out) + real Fullscreen preview (with theater overlay fallback & floating Save/Exit controls)
- [x] **Themes & Fonts (`src/store/theme.ts`, `src/components/ThemePicker.tsx`):** 5 themes (*Studio Dark*, *Professional*, *The Sims Plumbob*, *Daylight Pro*, *Cinema Noir*) + 5 fonts (*Lexend*, *Inter*, *Nunito*, *Space Grotesk*, *JetBrains Mono*), persisted to `localStorage` and synced to Excalidraw
- [x] **3D Sun & Building Shadows (`src/modules/sun/Sun3DView.tsx`, `sun3dMath.ts`, `sun3dMath.test.ts`):** interactive 360° orbit 3D compass stage, 3D sky-dome sun & solstice trajectories, real-time directional building & subject ground shadows, facade lighting, shade detection badge, time-lapse animation, 4 scene presets + live real-world OpenStreetMap building loader (Overpass API)
- [x] **CineStudio rename & live theme sync:** renamed embedded simulator header/title to **CineStudio** and added real-time CSS variable + Google Font mirroring (`syncThemeToFrame`) into the iframe
- [x] **Liquid-glass UI polish & performance optimization:** tactile pointer-tracking liquid-glass sheen on buttons, gliding frosted active-tab capsule & collapsible 62px icon rail in Sidebar, hover chunk prefetching, `.glass-bar` toolbars & `.glass-pill` HUDs across all 7 modules, `React.memo` + 4-slot RAW thumbnail concurrency cap + `content-visibility: auto`, and Vite `manualChunks` splitting (main entry reduced from 284 kB → 29.8 kB / 10 kB gzip)
- [x] **Firefox & universal browser support (`server/localFsPlugin.ts`, `src/modules/cull/localFsClient.ts`):** added Vite dev/preview local folder API with native Windows folder picker, direct path input, validated 8-bit SOF0/SOF2 RAW preview extraction (skips Canon 14-bit SOF3 sensor strips) + header-only RAW EXIF, Lightroom XMP writing, safe moves to `Selects/` & `Rejects/`, and Undo sort
- [x] **Removed LUT preview module** (6 focused modules: Whiteboard, Shot list, Storyboard, CineStudio, Sun & Light, Cull photos) and **fixed OSM 3D buildings & autocomplete location search** via OSMBuildings CDN + OSM Core API + Photon/Nominatim proxy
- [x] **Minimizable & responsive navigation (`Sidebar.tsx`, `App.tsx`):** collapsible desktop sidebar (`212px ↔ 58px` persisted to `localStorage`), mobile/tablet top header + slide-over drawer + quick bottom nav bar, and wrapping toolbars across all modules
- [x] **Advanced Weather Prediction & Animated Radar (`weather.ts`):** Open-Meteo (NOAA GFS / ECMWF) hourly & 7-day forecast with low/mid/high cloud layer breakdown, Golden Hour Sky Quality score, Drone/Light-Stand Wind Safety, lens fog/dew risk, plus live animated **Global Radar (RainViewer)** and **NOAA NEXRAD** overlay
- [x] **Separated Weather tab & Redesigned Sun & Light (`src/modules/weather/*`, `src/modules/sun/SunModule.tsx`, `src/components/LocationSearch.tsx`):** split Weather into its own full-width module under *Light & Scout* with Samsung/Windows Weather-style atmospheric hero banner + GPU rain/storm animations on rainy hours, custom SVG visualizations (`HourlyTempRainChart`, `WindCompassGauge`, `UvArcGauge`, `PressureDial`, `DewPointVisual`, `CloudLayersVisual`), **+48h Future Forecast Radar** (Open-Meteo NOAA GFS/ECMWF 9×7 bilinear canvas + wind flow arrows synced to selected hour, plus NOAA Global Rain & Storm IR live satellite on dark-styled free OSM tiles), and 7-day proportional temp-range bars; streamlined **Sun & Light** full-width with 3D Shadows / 2D Map toggle, always-visible Sky Dome polar chart, 24h scrubber, and 14-day golden hour planner (**9 test files, 28/28 tests passing**, clean `npm run build`)
- [x] **CineStudio full UI & animation parity + Static Cloud Deployment Hardening (`lightingBridge.ts`, `LightingModule.tsx`, `vite.config.ts`, `CullModule.tsx`, `Sun3DView.tsx`, `weather.ts`, `LocationSearch.tsx`):** matched CineStudio cards, inputs, borders, radii, cursor-tracking liquid sheen, hover lift, popover blur entrances, and smooth collapsible Setups drawer with main CineStage; hardened `dist/` with relative `base: "./"`, trimmed PWA precache + Workbox runtime caching, 1-time SPA-safe `checkLocalBridge()` memoization, direct browser OSM Core API 0.6 fallback, and universal `<input webkitdirectory>` cloud-Firefox photo culling + XMP/sort script export
- [x] `walkthrough.md` updated

## 3. Still to do ⏳

- [ ] Manual verification in Chrome/Edge (open `http://localhost:5173/`, test folder culling on a copy of a shoot folder, and test a real log video clip + `.cube` LUT)

## 4. How to resume

1. Open this folder and run `npm install` (only needed if `node_modules` is missing or incomplete).
2. `npm run typecheck`. Missing module files will be the first errors, so create them (see §3).
3. `npm run dev`, then open http://localhost:5173 in Chrome/Edge.
4. Tell the agent: *"Continue CineStage from PROGRESS.md"*.
5. **Update this file** after each finished step.

### Restore the original simulator if needed
`Copy-Item _backup\luxplot-stage-original.html index.html -Force`
