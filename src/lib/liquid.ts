/**
 * Lightweight pointer-tracking specular highlight for liquid-glass buttons and surfaces.
 * Updates --mx / --my directly on the target element (never on a parent container)
 * to avoid cascading style recalculations across children.
 */
export function onLiquidMove(e: React.PointerEvent<HTMLElement>) {
  if (e.pointerType !== "mouse") return;
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
  el.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
}
