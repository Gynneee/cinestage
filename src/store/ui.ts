import { create } from "zustand";

interface Toast {
  id: number;
  text: string;
  tone?: "info" | "good" | "bad";
}

interface UIState {
  toasts: Toast[];
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismiss: (id: number) => void;
}

let n = 0;
export const useUI = create<UIState>((set, get) => ({
  toasts: [],
  toast: (text, tone = "info") => {
    const id = ++n;
    set({ toasts: [...get().toasts, { id, text, tone }] });
    setTimeout(() => get().dismiss(id), 3200);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export const toast = (text: string, tone?: Toast["tone"]) => useUI.getState().toast(text, tone);
