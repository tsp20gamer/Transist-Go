import { afterEach, expect, it, vi } from "vitest";
import { readSchedule, saveSchedule } from "./offline";
const data = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => data.set(k, v),
  removeItem: (k: string) => data.delete(k),
});
afterEach(() => {
  data.clear();
  vi.useRealTimers();
});
it("retains an offline route and excludes GPS and nearby location queries", () => {
  saveSchedule("routes/verified", { route_id: "verified" });
  expect(readSchedule("routes/verified")).toEqual({ route_id: "verified" });
  saveSchedule("vehicles", { lat: 17, lon: 78 });
  saveSchedule("stops/nearby?lat=17&lon=78", []);
  expect(readSchedule("vehicles")).toBeUndefined();
  expect(readSchedule("stops/nearby?lat=17&lon=78")).toBeUndefined();
});
it("expires saved schedules after one day", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  saveSchedule("trips/known", { id: "known" });
  vi.setSystemTime(1000 + 86400001);
  expect(readSchedule("trips/known")).toBeUndefined();
});

it("serves a saved timetable through the API wrapper when fetch fails", async () => {
  const notices: Event[] = [];
  vi.stubGlobal("sessionStorage", { getItem: () => null });
  vi.stubGlobal("window", {
    dispatchEvent: (event: Event) => {
      notices.push(event);
      return true;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("offline fixture")),
  );
  saveSchedule("routes/offline-fixture", { route_id: "offline-fixture" });
  const { api } = await import("./data");
  expect(await api("routes/offline-fixture")).toEqual({
    route_id: "offline-fixture",
  });
  expect(notices[0].type).toBe("transitgo:cached");
  await expect(api("vehicles")).rejects.toThrow("offline fixture");
});
