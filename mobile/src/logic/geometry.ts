import { stop } from "../services/validation";
import { validCoordinate } from "../../../shared/freshness";
import type { MapGeometry } from "../map/NativeMap";
export function suppliedGeometry(
  segments: {
    coordinates: number[][];
    geometry_status?: string;
    stops?: Record<string, unknown>[];
  }[],
): MapGeometry {
  return {
    type: "FeatureCollection",
    stops: segments
      .flatMap((s) => s.stops || [])
      .flatMap((s) => {
        try {
          return [stop(s)];
        } catch {
          return [];
        }
      }),
    features: segments
      .filter(
        (s) =>
          s.geometry_status === "supplied_gtfs_shape" &&
          s.coordinates.length >= 2 &&
          s.coordinates.every(
            (p) => p.length >= 2 && validCoordinate(p[0], p[1]),
          ),
      )
      .map((s, i) => ({
        type: "Feature",
        properties: { color: i % 2 ? "#2950a0" : "#087f66" },
        geometry: { type: "LineString", coordinates: s.coordinates },
      })),
  };
}
