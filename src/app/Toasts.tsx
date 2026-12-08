import { useUI } from "../store/ui";

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto rounded-full border border-line bg-fill2 px-4 py-2 text-[13px] shadow-lg shadow-black/40"
          style={{
            animation: "toast-enter 220ms var(--ease-out)",
            color: t.tone === "bad" ? "var(--bad)" : t.tone === "good" ? "var(--good)" : "var(--ink)",
          }}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
