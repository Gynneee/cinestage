# CineStage – contributor contract (read first)

Project root: `c:\Users\daryl\Documents\Editing\Lighting Simulator\Claude`
Plan: `C:\Users\daryl\.gemini\antigravity\brain\ab16734b-c6e7-4192-8678-116dd16d53e6\implementation_plan.md` (read your module's section).

## Stack (already installed — do NOT add npm dependencies; ask the coordinator if truly needed)
Vite 6, React 18, TypeScript (strict), Tailwind 3, Dexie 4 + dexie-react-hooks (`useLiveQuery`), zustand,
lucide-react icons, exifr, suncalc, leaflet, perfect-freehand, @excalidraw/excalidraw 0.18, vitest.

## Rules
- Only create/edit files inside YOUR module folder `src/modules/<yours>/` (tests too: `*.test.ts` next to code).
  Shared files (`src/types.ts`, `src/store/db.ts`, `src/index.css`, `src/app/*`) are owned by the coordinator. If you need a
  change there, describe it in your final report instead (exception: none).
- Module entry: `src/modules/<yours>/<Entry>.tsx` must `export default function X({ project }: { project: Project })`.
  It is rendered inside an absolutely-positioned full-size container (`absolute inset-0`) to the right of the sidebar. Manage your own scrolling.
- Persistence: use `db` from `src/store/db.ts` (tables: projects, shots, lighting, frames, boards, luts, cull, clipLuts, kv) and `uid()`,
  `kvGet/kvSet` for misc settings. Types are in `src/types.ts`.
- Toasts: `import { toast } from "../../store/ui"` → `toast("Saved", "good" | "bad" | "info")`.
- Modal: `import { Modal } from "../../components/Modal"` (props: title, onClose, children, footer?, width?).
- Downloads: `downloadBlob(name, blob)` and `safeName()` in `src/lib/projectIO.ts`.
- Styling: dark theme via CSS vars and Tailwind colors: `bg-bg bg-panel bg-card bg-fill bg-fill2 border-line text-ink text-dim text-accent bg-accent text-on-accent bg-tint text-warn text-good text-bad`.
  Component classes in index.css: `.btn .btn-primary .btn-ghost .btn-icon .btn-sm .input .label .card .chip .kbd`.
  Font Lexend 13px base. Keep it calm, dense, pro-tool aesthetic (like Lightroom/Resolve, not a marketing site). Toolbar on top
  (h-12, border-b border-line, bg-panel), content below. Animations: 150–250ms, ease `var(--ease)`, only transform/opacity, respect reduced motion.
  Every button that's icon-only needs `title` + `aria-label`. Keyboard shortcuts are welcome; don't hijack keys while typing in inputs.
- Sun maths helpers already exist in `src/modules/sun/sun.ts` (coordinator wrote it; sun module agent may extend it, others import only).
- Verify: `npx tsc -b` (ignore errors in other modules' folders that are under construction — fix all in yours),
  `npx vitest run src/modules/<yours>`. Do NOT run `npm install`, do not start long-lived dev servers in background without stopping them.
  Shell is Windows PowerShell 5.1 (no `&&`).
- Final report to coordinator: files created, what works, limitations, any shared-file changes you need.
