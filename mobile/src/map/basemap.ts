/** A public mobile basemap, independent of transit data and tracking. */
export const STREET_STYLE="https://tiles.openfreemap.org/styles/liberty";
export const STREET_ATTRIBUTION="OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors";
export type MapMode="street"|"stops";
export function mapMode({online,demo,streetRequested,streetFailed}:{online:boolean;demo:boolean;streetRequested:boolean;streetFailed:boolean}):MapMode{
 return online&&!demo&&streetRequested&&!streetFailed?"street":"stops";
}

// Bus markers must not share the stop color, including at cluster zoom.
export const LIVE_BUS_COLOR = "#df6413";
export const LIVE_BUS_CLUSTER_COLOR = "#c75009";
export const TELANGANA_CENTER: [number, number] = [79.15, 17.9];
export const TELANGANA_BOUNDS: [number, number, number, number] = [77.2, 15.75, 81.5, 20];

export const MAP_MARKER_RADIUS = {stop: 2, stopCluster: 4, bus: 3.5, busCluster: 6.5} as const;
