import {observationAge} from "../../shared/freshness";
import { saveSchedule, readSchedule } from "./offline";
export type Item = {
  id: string;
  kind: string;
  name: string;
  stop_lat?: string;
  stop_lon?: string;
  distance_m?: number;
};
export type Stop = {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
  stop_sequence: string;
  arrival_time?: string;
  predicted_at?: number;
  role?: string;
};
export type Journey = { coordinates: number[][]; stops: Stop[]; segments?: {coordinates:number[][]}[] };
export type Vehicle = {
  id: string;
  registration: string | null;
  lat: number;
  lon: number;
  speed: number | null;
  bearing: number | null;
  timestamp: number | null;
  age: number | null;
  freshness: string;
  trip_id: string | null;
  route_id: string | null;
  match: Record<string, string> | null;
  journey?: Journey;
};
export const COLORS: Record<string, string> = {
  LIVE: "#07866b",
  DELAYED: "#cc8a1d",
  STALE: "#ce6543",
  "LAST KNOWN": "#69758a",
  UNKNOWN: "#8d72bb",
};
export function features(vehicles: Vehicle[]) {
  return {
    type: "FeatureCollection" as const,
    features: vehicles.map((v) => ({
      type: "Feature" as const,
      id: v.id,
      geometry: { type: "Point" as const, coordinates: [v.lon, v.lat] },
      properties: {
        id: v.id,
        freshness: v.freshness,
        color: COLORS[v.freshness],
        bearing: v.bearing ?? 0,
        heading: v.bearing !== null && v.freshness === "LIVE",
      },
    })),
  };
}
export async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const token = sessionStorage.getItem("transitgo.pilot") || "";
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  const cancel=()=>controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)controller.abort();
  try {
    const response = await fetch("/api/" + path, {
      headers: token ? { "X-Pilot-Token": token } : {},
      signal: controller.signal,
    });
    if (!response.ok)
      throw new Error(
        response.status === 401
          ? "Private pilot access token required. Open System to enter it."
          : "Unable to load this information. Try again.",
      );
    const value = await response.json();
    saveSchedule(path, value);
    return value;
  } catch (error) {
    if(signal?.aborted)throw error;
    const cached = readSchedule(path);
    if (cached !== undefined) {
      window.dispatchEvent(new Event("transitgo:cached"));
      return cached as T;
    }
    throw error;
  } finally {clearTimeout(timer);signal?.removeEventListener("abort",cancel);}
}
export function ageLabel(age: number | null) {
  if (age === null) return "Time unavailable";
  return age < 60 ? age + "s ago" : Math.floor(age / 60) + "m ago";
}
export function clock(epoch: number) {
  return new Date(epoch * 1000).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ageVehicle(
  v: Vehicle,
  now: number,
  thresholds = [90, 300, 900],
): Vehicle {
  return { ...v, ...observationAge(v.timestamp,now,thresholds) };
}

// Display a verified slice of the supplied shape; never synthesize geometry.
export function clipJourney(journey: Journey, stops: Stop[]): Journey {
  if (stops.length < 2 || !journey.coordinates.length)
    return { ...journey, stops, coordinates: [] };
  const closest = (stop: Stop) => {
    const lon = Number(stop.stop_lon),
      lat = Number(stop.stop_lat),
      scale = Math.cos((lat * Math.PI) / 180);
    let distance = Infinity,
      index = -1;
    journey.coordinates.forEach((point, i) => {
      const d = ((point[0] - lon) * scale) ** 2 + (point[1] - lat) ** 2;
      if (d < distance) {
        distance = d;
        index = i;
      }
    });
    return { index, metres: Math.sqrt(distance) * 111320 };
  };
  const a = closest(stops[0]),
    b = closest(stops[stops.length - 1]);
  return {
    ...journey,
    stops,
    coordinates:
      a.index < b.index && a.metres <= 200 && b.metres <= 200
        ? journey.coordinates.slice(a.index, b.index + 1)
        : [],
  };
}

export function observedAt(epoch: number) {
  return (
    new Date(epoch * 1000).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }) + " IST"
  );
}
