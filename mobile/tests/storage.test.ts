import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  cacheStatic,
  readCache,
  clearLocal,
  readPreferences,
  writePreferences,
  EMPTY,
  prune,
  TTL,
} from "../src/storage/store";
import { staticRequest, TransitGoApiError } from "../src/services/api";
import { onlineManager } from "@tanstack/react-query";
import { itinerary, a, b } from "./fixtures";
beforeEach(async () => {
  await AsyncStorage.clear();
  onlineManager.setOnline(true);
});
afterEach(() => jest.useRealTimers());
test("cache bounds and expiry prevent stale schedules being presented as current", async () => {
  for (let i = 0; i < 25; i++) await cacheStatic("stop:" + i, { stop: a });
  expect(await readCache("stop:0")).toBeUndefined();
  expect(await readCache("stop:24")).toBeDefined();
  expect(
    prune(
      [
        { key: "old", savedAt: 1, data: {} },
        { key: "future", savedAt: TTL + 10, data: {} },
      ],
      TTL + 2,
    ),
  ).toHaveLength(0);
});
test("private GPS, credentials and nearby data are never persisted", async () => {
  await cacheStatic("live:vehicle", { vehicle: { lat: 17, lon: 78 } });
  await cacheStatic("nearby:x", { location: { lat: 17 } });
  await cacheStatic("journey:fixture", {
    legs: [
      {
        provider_prediction: { predicted_arrival: 1000 },
        live: { vehicle: { lat: 17, lon: 78 } },
        token: "private",
      },
    ],
  });
  const values = JSON.stringify(
    await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()),
  );
  expect(values).not.toContain("private");
  expect(values).not.toContain("predicted_arrival");
  expect(values).not.toContain('"lat"');
  expect(await readCache("live:vehicle")).toBeUndefined();
});
test("favourites, recents, theme and static journeys survive and clear locally", async () => {
  await writePreferences({
    ...EMPTY,
    theme: "dark",
    home: a,
    work: b,
    favourites: [{ id: "route", name: "fixture", kind: "route" }],
    journeys: [{ savedAt: Date.now(), value: itinerary }],
    recents: [{ from: a, to: b }],
  });
  const r = await readPreferences();
  expect(r.theme).toBe("dark");
  expect(r.home?.stop_id).toBe(a.stop_id);
  expect(r.journeys[0].value.legs[0].live).toEqual({ status: "unavailable" });
  await clearLocal();
  expect(await readPreferences()).toEqual(EMPTY);
});
test("temporary network failure falls back only to unexpired static cache", async () => {
  await cacheStatic("stop:a", { stop: a });
  const result = await staticRequest<{ stop: typeof a }>("stop:a", async () => {
    throw Error("synthetic network failure");
  });
  expect(result.offline_reference).toBe(true);
  await expect(
    staticRequest("stop:a", async () => {
      throw new TransitGoApiError("denied", 401, "unauthorized");
    }),
  ).rejects.toThrow("denied");
});
test("offline static references do not send a network request", async () => {
  await cacheStatic("stop:a", { stop: a });
  onlineManager.setOnline(false);
  const request = jest.fn();
  expect((await staticRequest("stop:a", request)).offline_reference).toBe(true);
  expect(request).not.toHaveBeenCalled();
});
test("cancelled requests do not return cached success", async () => {
  await cacheStatic("stop:a", { stop: a });
  const c = new AbortController();
  c.abort();
  await expect(
    staticRequest(
      "stop:a",
      async () => {
        throw Error("cancelled");
      },
      c.signal,
    ),
  ).rejects.toThrow();
});
