import {RASTER_TILES} from "./map-config";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet.markercluster";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { journeySegments, validCoordinate } from "./planner";
import { COLORS, type Vehicle, type Journey, type Item } from "./data";

export default function RasterMap({
  vehicles,
  journey,
  items,
  scope,
  location,
  selected,
  onVehicle,
  onStop,
}: {
  vehicles: Vehicle[];
  journey: Journey | null;
  items: Item[];
  scope: string;
  location: [number, number] | null;
  selected: Vehicle | null;
  onVehicle: (id: string) => void;
  onStop: (item: Item) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null);
  const callback = useRef({ onVehicle, onStop });
  callback.current = { onVehicle, onStop };
  useEffect(() => {
    const m = L.map(root.current!, { zoomControl: false }).setView(
      [17.405, 78.4867],
      11,
    );
    L.tileLayer(RASTER_TILES, {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(m);
    L.control.zoom({ position: "topright" }).addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    map.current?.setView(
      scope === "Local" ? [17.545, 78.46] : [17.405, 78.4867],
      scope === "Local" ? 13 : scope === "Hyderabad" ? 11 : 7,
    );
  }, [scope]);
  useEffect(() => {
    if (!location) return;
    const m = map.current!;
    m.setView([location[1], location[0]], 14);
    const marker = L.circleMarker([location[1], location[0]], {
      radius: 9,
      color: "#fff",
      weight: 3,
      fillColor: "#147bb3",
      fillOpacity: 1,
    }).addTo(m);
    return () => {
      marker.remove();
    };
  }, [location]);
  const markerVersion=vehicles.map(v=>[v.id,v.lon,v.lat,v.freshness,v.bearing].join(':')).join('|');
  useEffect(() => {
    const m = map.current!;
    const group = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
    });
    vehicles.forEach((v) => {
      const heading =
        v.freshness === "LIVE" && v.bearing !== null
          ? '<span style="display:block;transform:rotate(' +
            v.bearing +
            'deg)">↑</span>'
          : "•";
      const marker = L.marker([v.lat, v.lon], {
        icon: L.divIcon({
          className:
            "raster-bus " + (v.freshness === "LIVE" ? "recent" : "older"),
          html:
            '<span style="background:' +
            COLORS[v.freshness] +
            '">' +
            heading +
            "</span>",
          iconSize: [26, 26],
        }),
      });
      marker.on("click", () => callback.current.onVehicle(v.id));
      group.addLayer(marker);
    });
    m.addLayer(group);
    return () => {
      m.removeLayer(group);
    };
  }, [markerVersion]);
  useEffect(() => {
    const m = map.current!,
      group = L.layerGroup().addTo(m);
    const bounds = L.latLngBounds([]);
    journeySegments(journey).forEach((segment, i) => {
      if (segment.coordinates.length < 2) return;
      const line = L.polyline(
        segment.coordinates.map((p) => [p[1], p[0]] as L.LatLngTuple),
        { color: i % 2 ? "#2950a0" : "#087f66", weight: 5 },
      ).addTo(group);
      bounds.extend(line.getBounds());
    });
    if (bounds.isValid())
      m.fitBounds(bounds, {
        paddingTopLeft:
          innerWidth > 1100
            ? [510, 140]
            : innerWidth > 800
              ? [430, 140]
              : [35, 135],
        paddingBottomRight: [45, innerWidth > 800 ? 100 : 400],
        maxZoom: 14,
      });
    const stops =
      journey?.stops ||
      items
        .filter((x) => x.kind === "stop")
        .map((x) => ({
          stop_id: x.id,
          stop_name: x.name,
          stop_lat: x.stop_lat,
          stop_lon: x.stop_lon,
        }));
    stops.forEach((s) => {
      if (validCoordinate(s.stop_lon, s.stop_lat)) {
        const marker = L.circleMarker(
          [Number(s.stop_lat), Number(s.stop_lon)],
          {
            radius: "role" in s && s.role !== "intermediate" ? 8 : 4,
            color: "#526f80",
            weight: 2,
            fillColor:
              "role" in s && s.role === "origin"
                ? "#087f66"
                : "role" in s && s.role === "destination"
                  ? "#142e46"
                  : "role" in s && s.role === "transfer"
                    ? "#2950a0"
                    : "#fff",
            fillOpacity: 1,
          },
        ).addTo(group);
        marker.on("click", () =>
          callback.current.onStop({
            id: s.stop_id,
            name: s.stop_name,
            kind: "stop",
            stop_lat: s.stop_lat,
            stop_lon: s.stop_lon,
          }),
        );
      }
    });
    if (!bounds.isValid() && journey) {
      const valid = stops.filter((s) =>
        validCoordinate(s.stop_lon, s.stop_lat),
      );
      if (valid.length > 1)
        m.fitBounds(
          L.latLngBounds(
            valid.map((s) => [Number(s.stop_lat), Number(s.stop_lon)]),
          ),
          { padding: [70, 100], maxZoom: 13 },
        );
    }
    return () => {
      group.remove();
    };
  }, [journey, items]);
  useEffect(() => {
    if (!selected) return;
    const m = map.current!;
    m.setView([selected.lat, selected.lon], 14);
    const halo = L.circleMarker([selected.lat, selected.lon], {
      radius: 20,
      color: "#153745",
      weight: 3,
      fillOpacity: 0,
    }).addTo(m);
    return () => {
      halo.remove();
    };
  }, [selected]);
  return (
    <div
      className="map-canvas raster"
      ref={root}
      aria-label="Hyderabad raster transport map"
    />
  );
}
