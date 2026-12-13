import { create } from "zustand";
export type Saved = { id: string; name: string; kind: string };
function readSaved(): Saved[] {
  try {
    const data = JSON.parse(localStorage.getItem("transitgo.saved") || "[]");
    return Array.isArray(data)
      ? data.filter(
          (x) =>
            x &&
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            typeof x.kind === "string",
        )
      : [];
  } catch {
    return [];
  }
}
export const useStore = create<{
  saved: Saved[];
  toggle: (x: Saved) => void;
  theme: string;
  setTheme: () => void;
}>((set) => ({
  saved: readSaved(),
  toggle: (x) =>
    set((state) => {
      const saved = state.saved.some((s) => s.id === x.id && s.kind === x.kind)
        ? state.saved.filter((s) => !(s.id === x.id && s.kind === x.kind))
        : [...state.saved, x];
      localStorage.setItem("transitgo.saved", JSON.stringify(saved));
      return { saved };
    }),
  theme: localStorage.getItem("transitgo.theme") || "light",
  setTheme: () =>
    set((state) => {
      const theme = state.theme === "light" ? "dark" : "light";
      localStorage.setItem("transitgo.theme", theme);
      return { theme };
    }),
}));
