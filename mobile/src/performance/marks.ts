import BuildConfig from "../config/build.json";
export type Milestone =
  "shell_committed" | "map_first_fully_rendered" | "transport_response";
/** Local opt-in JS-relative milestones; never a native cold-start/FPS measurement. */
export function recorder(
  enabled: boolean,
  clock: () => number,
  sink: (event: { event: Milestone; js_elapsed_ms: number }) => void,
) {
  const origin = enabled ? clock() : 0;
  const seen = new Set<Milestone>();
  return (event: Milestone) => {
    if (
      !enabled ||
      ![
        "shell_committed",
        "map_first_fully_rendered",
        "transport_response",
      ].includes(event) ||
      seen.has(event)
    )
      return;
    seen.add(event);
    sink({
      event,
      js_elapsed_ms: Math.max(0, Math.round((clock() - origin) * 100) / 100),
    });
  };
}
export const mark = recorder(
  BuildConfig.benchmark === true,
  () => performance.now(),
  (event) => console.info("TransitGoPerf " + JSON.stringify(event)),
);
