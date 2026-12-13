import { mark } from "../performance/marks";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import {
  Map,
  Camera,
  GeoJSONSource,
  Layer,
  Images,
  TransformRequestManager,
  type CameraRef,
  type StyleSpecification,
} from "@maplibre/maplibre-react-native";
import type { FeatureCollection } from "geojson";
import type { StopRecord, VehiclePosition } from "../../../shared/contracts";
import { stopsFeatures, vehicleFeatures } from "../logic/policy";
import { useRuntime } from "../hooks/runtime";
import {BUS_ICONS, BUS_ICON_SCALE} from "./busIcons";
import { STREET_STYLE, LIVE_BUS_COLOR, LIVE_BUS_CLUSTER_COLOR, MAP_MARKER_RADIUS, type MapMode } from "./basemap";
export type Bounds = [number, number, number, number];
export type MapGeometry = {
  stops?: StopRecord[];
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: Record<string, unknown>;
    geometry: { type: "LineString"; coordinates: number[][] };
  }[];
};
export default function NativeMap({
  stops,
  stopsVisible = true,
  highlightedStop,
  vehicles,
  now,
  geometry,
  mode,
  initialCenter,
  scope,
  center,
  zoom,
  onBounds,
  onZoom,
  onStop,
  onVehicle,
  onFail,
}: {
  stops: StopRecord[];
  stopsVisible?: boolean;
  highlightedStop?: StopRecord | null;
  vehicles: VehiclePosition[];
  now: number;
  geometry: MapGeometry | null;
  mode: MapMode;
  initialCenter: [number, number];
  scope: "Hyderabad" | "Telangana";
  center: [number, number] | null;
  zoom: number;
  onBounds: (b: Bounds) => void;
  onZoom: (z: number) => void;
  onStop: (id: string) => void;
  onVehicle: (id: string) => void;
  onFail: () => void;
}) {
  const { colors: c } = useRuntime();
  const [loaded, setLoaded] = useState(false);
  const [rendered,setRendered]=useState(false);
  const ready=mode==="street"?rendered:loaded;
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => fail.current(), 15000);
    return () => clearTimeout(timer);
  }, [ready]);
  const camera = useRef<CameraRef>(null);
  const observedZoom = useRef(11);
  const initial = useRef({center:initialCenter,zoom});
  const style=useMemo<string|StyleSpecification>(()=>mode==="street"?STREET_STYLE:({
    version:8,sources:{},layers:[{id:"canvas",type:"background",paint:{"background-color":c.dark?"#102c36":"#e8f1eb"}}],
  }),[mode,c.dark]);
  useEffect(() => {
    const id = TransformRequestManager.addHeader({
      id: "transitgo-identification",
      name: "User-Agent",
      value: "TransitGo/0.9 Android (city.transitgo.app)",
    });
    return () => TransformRequestManager.removeHeader(id);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    camera.current?.jumpTo({
      center: center || initial.current.center,
      zoom,
    });
  }, [center, scope, loaded]);
  useEffect(() => {
    if (loaded && Math.abs(observedZoom.current - zoom) > 0.01)
      camera.current?.zoomTo(zoom, { duration: 0 });
  }, [zoom, loaded]);
  useEffect(() => {
    if (!loaded) return;
    const coords =
      geometry?.features.flatMap((f) => f.geometry.coordinates) || [];
    if (coords.length > 1) {
      let west=Infinity, south=Infinity, east=-Infinity, north=-Infinity;
      for(const [lon,lat] of coords) {
        if(!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        west=Math.min(west,lon); south=Math.min(south,lat);
        east=Math.max(east,lon); north=Math.max(north,lat);
      }
      if(!Number.isFinite(west) || (west===east && south===north)) return;
      camera.current?.fitBounds(
        [west, south, east, north],
        { padding: { top: 70, bottom: 80, left: 30, right: 30 }, duration: 0 },
      );
    }
  }, [geometry, loaded]);
  const busKey = vehicles
    .map((v) => [v.id, v.lat, v.lon, v.timestamp].join(":"))
    .join("|");
  const points = useMemo(
    () => vehicleFeatures(vehicles, now),
    [busKey, Math.floor(now / 15)],
  );
  const passengerPoint = useMemo<FeatureCollection>(() => ({
    type: "FeatureCollection",
    features: center ? [{
      type: "Feature", properties: {},
      geometry: { type: "Point", coordinates: center },
    }] : [],
  }), [center]);
  const stopData = useMemo(
    () =>
      stopsFeatures(stopsVisible ? [
        ...new globalThis.Map(
          [...stops, ...(geometry?.stops || [])].map((s) => [s.stop_id, s]),
        ).values(),
      ] : []),
    [stops, geometry, stopsVisible],
  );
  return (
    <View
      style={{ flex: 1, minHeight: 100 }}
      accessibilityLabel={mode==="street"?"TransitGo street map":"TransitGo stops-only map"}
    >
      <Map
        style={{ flex: 1 }}
        mapStyle={style}
        attribution
        attributionPosition={{ bottom: 12, left: 8 }}
        onDidFinishRenderingMapFully={() => { setRendered(true); mark("map_first_fully_rendered"); }}
        onDidFinishLoadingMap={() => setLoaded(true)}
        onDidFailLoadingMap={onFail}
        onRegionDidChange={(e) => {
          const {zoom: nextZoom,bounds: nextBounds} = e.nativeEvent;
          if(Number.isFinite(nextZoom)) { observedZoom.current = nextZoom; onZoom(nextZoom); }
          if(Array.isArray(nextBounds) && nextBounds.length===4 && nextBounds.every(Number.isFinite) &&
              nextBounds[0]<nextBounds[2] && nextBounds[1]<nextBounds[3]) onBounds(nextBounds);
        }}
      >
        <Camera
          ref={camera}
          initialViewState={initial.current}
        />
        {geometry && (
          <GeoJSONSource id="journey" data={geometry as FeatureCollection}>
            <Layer
              type="line"
              id="journey-lines"
              paint={{
                "line-color": ["coalesce", ["get", "color"], "#087f66"],
                "line-width": 5,
              }}
            />
          </GeoJSONSource>
        )}
        <Images images={BUS_ICONS} />
        <GeoJSONSource
          id="stops"
          data={stopData}
          cluster
          clusterRadius={35}
          onPress={(e) => {
            const f = e.nativeEvent.features?.[0];
            if (f?.properties?.id) onStop(String(f.properties.id));
            else if (f?.geometry.type === "Point")
              camera.current?.easeTo({
                center: f.geometry.coordinates as [number, number],
                zoom: Math.min(19, observedZoom.current + 1),
                duration: 150,
              });
          }}
        >
          <Layer
            id="stop-points"
            type="circle"
            paint={{
              "circle-color": c.primary,
              "circle-radius": ["case", ["has", "point_count"], MAP_MARKER_RADIUS.stopCluster, MAP_MARKER_RADIUS.stop],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 0.75,
            }}
          />
        </GeoJSONSource>
        <GeoJSONSource
          id="buses"
          data={points}
          cluster
          clusterRadius={45}
          onPress={(e) => {
            const f = e.nativeEvent.features?.[0];
            if (f?.properties?.id) onVehicle(String(f.properties.id));
            else if (f?.geometry.type === "Point")
              camera.current?.easeTo({
                center: f.geometry.coordinates as [number, number],
                zoom: Math.min(19, observedZoom.current + 1),
                duration: 150,
              });
          }}
        >
          <Layer
            id="bus-points"
            type="circle"
            paint={{
              "circle-radius": ["case", ["has", "point_count"], MAP_MARKER_RADIUS.busCluster, MAP_MARKER_RADIUS.bus],
              "circle-color": [
                "case", ["has", "point_count"], LIVE_BUS_CLUSTER_COLOR,
                [
                "match",
                ["get", "freshness"],
                "LIVE",
                LIVE_BUS_COLOR,
                "DELAYED",
                "#c78b20",
                "STALE",
                "#bc6547",
                "LAST KNOWN",
                "#7c8795",
                "#5f7588",
                ],
              ],
              "circle-opacity": ["case", ["has", "point_count"], 0.16, 1],
              "circle-stroke-color": ["case", ["has", "point_count"], LIVE_BUS_CLUSTER_COLOR, "#fff"],
              "circle-stroke-width": ["case", ["has", "point_count"], 1.6, 0.8],
            }}
          />
          <Layer id="bus-icons" type="symbol" layout={{
            "icon-image":["case",["has","point_count"],"bus-group",["==",["get","freshness"],"LIVE"],"bus-live","bus-older"],
            "icon-size": BUS_ICON_SCALE,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          }} />
        </GeoJSONSource>
        {highlightedStop && (
          <GeoJSONSource id="highlighted-stop" data={stopsFeatures([highlightedStop])}>
            <Layer id="highlighted-stop-ring" type="circle" paint={{
              "circle-color": "#098064",
              "circle-radius": 8,
              "circle-stroke-width": 2,
              "circle-stroke-color": "#ffffff",
            }}/>
          </GeoJSONSource>
        )}
        <GeoJSONSource id="my-location" data={passengerPoint}>
          <Layer id="my-location-point" type="circle" paint={{
            "circle-color": "#2563eb",
            "circle-radius": 9,
            "circle-stroke-width": 3,
            "circle-stroke-color": "#ffffff",
          }} />
        </GeoJSONSource>
      </Map>
    </View>
  );
}
