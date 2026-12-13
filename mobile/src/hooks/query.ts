import { useEffect, useState } from "react";
import { useIsFocused } from "../navigation";
import { useRuntime } from "./runtime";
export function useActiveScreen(requireConfigured = true) {
  const { active, configured } = useRuntime();
  const focused = useIsFocused();
  return active && focused && (!requireConfigured || configured);
}
export function useDebounced<T>(value: T, ms = 250) {
  const [result, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return result;
}
export function useObservationClock(enabled: boolean) {
  const { active } = useRuntime();
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    setNow(Date.now() / 1000);
    if (!enabled || !active) return;
    const t = setInterval(() => setNow(Date.now() / 1000), 15000);
    return () => clearInterval(t);
  }, [enabled, active]);
  return now;
}
