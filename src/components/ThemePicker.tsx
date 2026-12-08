import { Check, Palette, Type } from "lucide-react";
import { Modal } from "./Modal";
import { onLiquidMove } from "../lib/liquid";
import { FONTS, THEMES, useTheme } from "../store/theme";

export function ThemePickerModal({ onClose }: { onClose: () => void }) {
  const { theme, font, setTheme, setFont } = useTheme();

  return (
    <Modal
      title="Theme & Typography"
      onClose={onClose}
      width={560}
      footer={
        <button className="btn btn-primary" onPointerMove={onLiquidMove} onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-dim">
            <Palette size={13} /> Workspace Theme
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {THEMES.map((t) => {
              const active = theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id, true)}
                  className={`card-interactive flex items-start gap-3 rounded-xl border p-3 text-left ${
                    active
                      ? "border-accent bg-tint shadow-sm"
                      : "border-line bg-bg"
                  }`}
                >
                  <div className="mt-0.5 flex shrink-0 overflow-hidden rounded-lg border border-line/80 shadow-sm">
                    <span className="h-7 w-4" style={{ background: t.swatches[0] }} />
                    <span className="h-7 w-4" style={{ background: t.swatches[1] }} />
                    <span className="h-7 w-4" style={{ background: t.swatches[2] }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-ink">{t.name}</span>
                      {active && <Check size={14} className="shrink-0 text-accent" />}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-dim">{t.tagline}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-dim">
            <Type size={13} /> Interface Font
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {FONTS.map((f) => {
              const active = font === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => setFont(f.id)}
                  style={{ fontFamily: f.family }}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                    active ? "border-accent bg-tint" : "border-line bg-bg hover:border-fill2"
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-ink">{f.name}</div>
                    <div className="text-[11px] text-dim">{f.sample}</div>
                  </div>
                  {active && <Check size={14} className="text-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
