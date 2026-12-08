/**
 * Bridge to the embedded Luxplot Stage simulator (public/lighting/index.html).
 * The simulator autosaves its full scene doc to localStorage["luxplot-stage-v1"]
 * (same origin as the hub), and restores it on boot. We use that slot to capture
 * and restore setups without touching the compiled simulator code.
 */
export const LUXPLOT_KEY = "luxplot-stage-v1";
const BASE_URL = (import.meta as any).env?.BASE_URL ?? "/";
export const LUXPLOT_SRC = `${BASE_URL.endsWith("/") ? BASE_URL : `${BASE_URL}/`}lighting/index.html`;

export interface LuxplotFile {
  app: "luxplot-stage";
  version: 1;
  doc: unknown;
  monitor?: unknown;
}

export function readCurrentDoc(storage: Storage = localStorage): unknown | null {
  const raw = storage.getItem(LUXPLOT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Accepts either a bare doc or the simulator's exported "lighting-scene.json" wrapper. */
export function normalizeDoc(input: unknown): unknown {
  if (input && typeof input === "object" && (input as any).app === "luxplot-stage" && "doc" in (input as any)) {
    return (input as LuxplotFile).doc;
  }
  return input;
}

export function itemCount(doc: unknown): number {
  const items = (doc as any)?.items;
  return Array.isArray(items) ? items.length : 0;
}

/**
 * Load a doc into the simulator. Blank the iframe first so a pending debounced
 * autosave from the old scene can't overwrite the doc we write.
 */
export async function loadDocIntoFrame(iframe: HTMLIFrameElement, doc: unknown, storage: Storage = localStorage) {
  await new Promise<void>((res) => {
    const done = () => {
      iframe.removeEventListener("load", done);
      res();
    };
    iframe.addEventListener("load", done);
    iframe.src = "about:blank";
    setTimeout(done, 1500);
  });
  storage.setItem(LUXPLOT_KEY, JSON.stringify(doc));
  iframe.src = LUXPLOT_SRC;
}

export function toLuxplotFile(doc: unknown): LuxplotFile {
  return { app: "luxplot-stage", version: 1, doc };
}

const SYNC_STYLE_ID = "cinestage-theme-sync";
const SYNC_FONT_ID = "cinestage-font-sync";
const THEME_VARS = [
  "--bg",
  "--panel",
  "--card",
  "--fill",
  "--fill2",
  "--line",
  "--ink",
  "--dim",
  "--accent",
  "--on-accent",
  "--tint",
  "--warn",
  "--good",
  "--bad",
  "--sheen",
  "--radius-card",
  "--ease-out",
  "--font-sans",
] as const;

/**
 * Mirror the active CineStage theme CSS variables, radii, borders, typography,
 * and tactile micro-animations (cursor-tracking sheen, card hover lift, spring
 * press scale, blur-masked popovers) into the same-origin CineStudio iframe.
 */
export function syncThemeToFrame(iframe: HTMLIFrameElement | null) {
  if (!iframe) return;
  try {
    const doc = iframe.contentDocument;
    if (!doc?.head || !doc.documentElement) return;

    const computed = getComputedStyle(document.documentElement);
    const theme = document.documentElement.getAttribute("data-theme") ?? "studio";
    const scheme = computed.colorScheme || "dark";
    const decls = THEME_VARS.map((v) => {
      const val = computed.getPropertyValue(v).trim();
      return val ? `${v}:${val}` : "";
    })
      .filter(Boolean)
      .join(";");

    doc.documentElement.setAttribute("data-theme", theme);

    // Mirror Google Fonts stylesheet link once so Inter/Nunito/Space Grotesk/JetBrains Mono work inside iframe
    if (!doc.getElementById(SYNC_FONT_ID)) {
      const parentFont = document.querySelector<HTMLLinkElement>('link[href*="fonts.googleapis.com/css2"]');
      if (parentFont?.href) {
        const link = doc.createElement("link");
        link.id = SYNC_FONT_ID;
        link.rel = "stylesheet";
        link.href = parentFont.href;
        doc.head.appendChild(link);
      }
    }

    // Wire pointer-tracking liquid sheen & Escape forwarding once per iframe document load
    if (!doc.documentElement.dataset.cinestageFx) {
      doc.documentElement.dataset.cinestageFx = "1";
      doc.addEventListener(
        "pointermove",
        (ev) => {
          const target = ev.target as Element | null;
          const el = target?.closest?.(".lx-btn, .lx-tile, .lx-env") as HTMLElement | null;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          el.style.setProperty("--mx", `${ev.clientX - rect.left}px`);
          el.style.setProperty("--my", `${ev.clientY - rect.top}px`);
        },
        { passive: true },
      );
      doc.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") {
          window.postMessage({ type: "cinestage:esc" }, window.location.origin);
        }
      });
    }

    let style = doc.getElementById(SYNC_STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement("style");
      style.id = SYNC_STYLE_ID;
      doc.head.appendChild(style);
    }

    const btnRadius = theme === "sims" ? "9999px" : "8px";
    const cardRadius = theme === "sims" ? "16px" : "12px";
    const extraLight =
      scheme === "light"
        ? `.lx-switch::after{background:#ffffff;box-shadow:0 1px 2px rgba(0,0,0,.22)}.lx-card{box-shadow:0 2px 10px rgba(0,0,0,.06)}`
        : "";

    style.textContent = `
@keyframes cs-fade-up{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
@keyframes cs-pop-in{from{opacity:0;transform:scale(.96) translateY(4px);filter:blur(2px)}to{opacity:1;transform:scale(1) translateY(0);filter:blur(0)}}

html,body{background:var(--bg);color:var(--ink);color-scheme:${scheme};}
html body .lx{${decls};--ease:cubic-bezier(0.23,1,0.32,1);color-scheme:${scheme};font-family:var(--font-sans)!important;background:var(--bg)!important;color:var(--ink)!important;}

/* Match CineStage panel & card language */
html body .lx .lx-panel{background:var(--panel)!important;}
html body .lx .lx-card{
  background:var(--card)!important;
  border:1px solid var(--line)!important;
  border-radius:${cardRadius}!important;
  animation:cs-fade-up 220ms var(--ease) both;
  transition:border-color 160ms ease,background-color 160ms ease;
}

/* Match CineStage tactile buttons + pointer-tracking radial sheen */
html body .lx .lx-btn{
  position:relative;
  overflow:hidden;
  border-radius:${btnRadius}!important;
  border:1px solid transparent;
  transition:transform 140ms var(--ease),background-color 150ms ease,color 150ms ease,border-color 150ms ease,filter 150ms ease!important;
}
html body .lx .lx-btn::before,
html body .lx .lx-env::before{
  content:"";
  position:absolute;
  inset:0;
  pointer-events:none;
  opacity:0;
  background:radial-gradient(92px circle at var(--mx,50%) var(--my,0%),var(--sheen,rgba(255,255,255,0.14)),transparent 70%);
  transition:opacity 200ms ease;
}
html body .lx .lx-btn.lx-primary::before{
  background:radial-gradient(105px circle at var(--mx,50%) var(--my,0%),rgba(255,255,255,0.3),transparent 70%);
}
html body .lx .lx-btn:active:not(:disabled){transform:scale(0.97)!important;}
html body .lx .lx-btn[aria-pressed="true"]{
  background:var(--tint)!important;
  color:var(--accent)!important;
  border-color:transparent!important;
}
/* Keep buttons inside pill toolbars (Move/Rotate, 3/4/Front/Top) concentric with the outer capsule */
html body .lx .rounded-full .lx-btn{
  border-radius:9999px!important;
  border-color:transparent!important;
}

/* Match CineStage interactive fixture tiles & background scene cards */
html body .lx .lx-tile{
  border-radius:10px!important;
  border:1px solid var(--line)!important;
  background:var(--fill)!important;
  transition:transform 180ms var(--ease),border-color 160ms ease,background-color 160ms ease!important;
}
html body .lx .lx-env{
  position:relative;
  overflow:hidden;
  border-radius:10px!important;
  border:1px solid transparent!important;
  transition:transform 180ms var(--ease),border-color 160ms ease,background-color 160ms ease,color 150ms ease!important;
}
html body .lx .lx-env img{border-radius:7px!important;}
html body .lx .lx-env[aria-pressed="true"]{
  border-color:color-mix(in srgb,var(--accent) 55%,transparent)!important;
}
html body .lx .lx-env:active,html body .lx .lx-tile:active{transform:scale(0.97)!important;}

/* Match CineStage inputs, selects & scene list rows */
html body .lx .lx-sel{
  border-radius:8px!important;
  border:1px solid var(--line)!important;
  background:var(--card)!important;
  transition:border-color 150ms ease,background-color 150ms ease;
}
html body .lx .lx-sel:focus{border-color:var(--accent)!important;outline:none;}
html body .lx .lx-num{border-radius:6px!important;}
html body .lx .lx-row{
  border-radius:8px!important;
  border:1px solid transparent;
  transition:background-color 150ms ease,border-color 150ms ease,transform 160ms var(--ease)!important;
}
html body .lx .lx-row[data-on="true"]{
  border-color:color-mix(in srgb,var(--accent) 35%,transparent);
}

/* Match CineStage blur-masked popover entrance */
html body .lx .lx-pop{
  border:1px solid var(--line)!important;
  border-radius:${cardRadius}!important;
  animation:cs-pop-in 180ms var(--ease) both;
}

/* Smooth hover lift & sheen on fine pointers */
@media (hover:hover) and (pointer:fine){
  html body .lx .lx-btn:hover:not(:disabled)::before,
  html body .lx .lx-env:hover::before{opacity:1;}
  html body .lx .lx-tile:hover:not(:disabled){
    transform:translateY(-2px);
    border-color:var(--fill2)!important;
    background:var(--fill2)!important;
  }
  html body .lx .lx-env:hover:not([aria-pressed="true"]){
    transform:translateY(-2px);
    border-color:var(--fill2)!important;
    background:var(--fill)!important;
  }
  html body .lx .lx-row:hover:not([data-on="true"]){
    background:var(--fill)!important;
  }
}

/* Match CineStage thin scrollbars */
html body .lx *::-webkit-scrollbar{width:8px;height:8px}
html body .lx *::-webkit-scrollbar-thumb{background:var(--fill2);border-radius:99px}
html body .lx *::-webkit-scrollbar-track{background:transparent}

@media (prefers-reduced-motion:reduce){
  html body .lx *,html body .lx *::before,html body .lx *::after{
    animation-duration:0.01ms!important;
    transition-duration:0.01ms!important;
  }
}
${extraLight}
`;
  } catch {
    // Ignore if iframe is transitioning through about:blank
  }
}

/**
 * Best-effort thumbnail grab from the simulator's WebGL canvas. Returns null if the
 * drawing buffer isn't readable (blank) so the caller can fall back.
 */
export async function grabThumbnail(iframe: HTMLIFrameElement, maxW = 480): Promise<Blob | null> {
  try {
    const d = iframe.contentDocument;
    if (!d) return null;
    const canvases = Array.from(d.querySelectorAll("canvas")) as HTMLCanvasElement[];
    if (!canvases.length) return null;
    const src = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    // wait one frame so the buffer is freshly presented
    await new Promise((r) => (iframe.contentWindow ?? window).requestAnimationFrame(() => r(null)));
    const scale = Math.min(1, maxW / src.width);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(src.width * scale));
    c.height = Math.max(1, Math.round(src.height * scale));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4 * 97) if (px[i] + px[i + 1] + px[i + 2] > 12) lit++;
    if (lit < 8) return null;
    return await new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", 0.85));
  } catch {
    return null;
  }
}
