import AsyncStorage from "@react-native-async-storage/async-storage";
import type { JourneyItinerary, StopRecord } from "../../../shared/contracts";
import {
  stop as validateStop,
  journey as validateJourney,
} from "../services/validation";
import { staticOnly, staticJourney } from "../logic/policy";
export type Favourite = { id: string; name: string; kind: "route" | "stop" };
export type Recent = { from: StopRecord; to: StopRecord };
export type Preferences = {
  theme: "light" | "dark" | "system";
  demoMode?:boolean;
  api: string;
  favourites: Favourite[];
  journeys: { value: JourneyItinerary; savedAt: number }[];
  recents: Recent[];
  home?: StopRecord;
  work?: StopRecord;
};
export const EMPTY: Preferences = {
  theme: "system",
  api: "",
  favourites: [],
  journeys: [],
  recents: [],
};
const PREF = "transitgo.native.preferences.v1",
  CACHE = "transitgo.native.static.v1";
const DAY = 86400000;
export const TTL = DAY;
export type CacheEntry = { key: string; savedAt: number; data: unknown };
export function prune(entries: CacheEntry[], now = Date.now()) {
  return entries
    .filter(
      (e) =>
        Number.isFinite(e.savedAt) && now >= e.savedAt && now - e.savedAt < DAY,
    )
    .slice(-20);
}
let writes: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>) {
  const task = writes.then(fn, fn);
  writes = task.catch(() => {});
  return task;
}
export async function readPreferences(namespace:'normal'|'demo'='normal'): Promise<Preferences> {
  try {
    const p = JSON.parse((await AsyncStorage.getItem(namespace==='demo'?PREF+'.demo':PREF)) || "null");
    if (!p || !Array.isArray(p.favourites) || !Array.isArray(p.journeys))
      return EMPTY;
    return {
      ...EMPTY,
      ...(staticOnly(p) as Preferences),
      demoMode: typeof p.demoMode === "boolean" ? p.demoMode : undefined,
      theme: ["light", "dark", "system"].includes(p.theme) ? p.theme : "system",
      favourites: p.favourites
        .filter(
          (x: Favourite) =>
            ["stop", "route"].includes(x.kind) &&
            typeof x.id === "string" &&
            typeof x.name === "string",
        )
        .slice(-50),
      journeys: p.journeys
        .slice(-6)
        .filter((j: { savedAt: number; value: JourneyItinerary }) => {
          try {
            validateJourney({
              itineraries: [j.value],
            } as import("../../../shared/contracts").JourneyResponse);
            return (
              Number.isFinite(j.savedAt) &&
              Date.now() >= j.savedAt &&
              Date.now() - j.savedAt < 30 * DAY
            );
          } catch {
            return false;
          }
        }),
      recents: Array.isArray(p.recents)
        ? p.recents.slice(-8).filter((r: Recent) => {
            try {
              validateStop(r.from);
              validateStop(r.to);
              return true;
            } catch {
              return false;
            }
          })
        : [],
      home: p.home ? validateStop(p.home) : undefined,
      work: p.work ? validateStop(p.work) : undefined,
    };
  } catch {
    return EMPTY;
  }
}
export async function writePreferences(p: Preferences,namespace:'normal'|'demo'='normal') {
  const clean = {
    ...(staticOnly(p) as Preferences),
    favourites: p.favourites.slice(-50),
    journeys: p.journeys
      .slice(-6)
      .map((j) => ({ ...j, value: staticJourney(j.value) })),
    recents: p.recents.slice(-8),
  };
  const text = JSON.stringify(clean);
  if (text.length > 180000)
    throw Error("Saved data limit reached. Remove an old journey first.");
  return serial(() => AsyncStorage.setItem(namespace==='demo'?PREF+'.demo':PREF,text));
}
export async function readCache(key: string): Promise<CacheEntry | undefined> {
  try {
    return prune(JSON.parse((await AsyncStorage.getItem(CACHE)) || "[]")).find(
      (e) => e.key === key,
    );
  } catch {
    return undefined;
  }
}
export async function cacheStatic(key: string, data: unknown) {
  if (
    !/^(stops:|stop:|routes:|route:|trip:|departures:|journey:|geometry:)/.test(
      key,
    ) ||
    key.length > 500
  )
    return;
  return serial(async () => {
    let entries: CacheEntry[] = [];
    try {
      entries = prune(JSON.parse((await AsyncStorage.getItem(CACHE)) || "[]"));
    } catch {}
    const entry = { key, savedAt: Date.now(), data: staticOnly(data) };
    if (JSON.stringify(entry).length > 90000) return;
    entries = [...entries.filter((e) => e.key !== key), entry].slice(-20);
    while (JSON.stringify(entries).length > 350000) entries.shift();
    await AsyncStorage.setItem(CACHE, JSON.stringify(entries));
  });
}
export async function clearLocal() {
  await serial(() => AsyncStorage.multiRemove([PREF,PREF+'.demo',CACHE]));
}
export async function clearCache() {
  await serial(() => AsyncStorage.removeItem(CACHE));
}
