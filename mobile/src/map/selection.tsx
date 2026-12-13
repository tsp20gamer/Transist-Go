import { createContext, useContext, useState, type ReactNode } from "react";
import { useRuntime } from "../hooks/runtime";
import type { MapGeometry } from "./NativeMap";
const C = createContext<{
  geometry: MapGeometry | null;
  setGeometry: (g: MapGeometry | null) => void;
}>({ geometry: null, setGeometry: () => {} });
export function SelectionProvider({ children }: { children: ReactNode }) {
  const { demo } = useRuntime();
  const namespace = demo ? "demo" : "normal";
  const [selected, setSelected] = useState<{namespace:string;geometry:MapGeometry|null}>({namespace,geometry:null});
  const geometry = selected.namespace === namespace ? selected.geometry : null;
  const setGeometry = (g:MapGeometry|null) => setSelected({namespace,geometry:g});
  return <C.Provider value={{ geometry, setGeometry }}>{children}</C.Provider>;
}
export const useMapSelection = () => useContext(C);
