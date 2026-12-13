/** React Native component fixtures, not emulator/screenshots or actual transport evidence. */
import React from "react";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text } from "react-native";
import { Button, Page } from "../src/components/ui";
import { MapBoundary } from "../src/map/MapBoundary";
import { StopSearch } from "../src/components/StopSearch";
import RouteDetailScreen from "../src/screens/RouteDetailScreen";
import MapScreen from "../src/screens/MapScreen";
import StopDetailScreen from "../src/screens/StopDetailScreen";
import RoutesScreen from "../src/screens/RoutesScreen";
import SettingsScreen from "../src/screens/SettingsScreen";
import PlannerScreen from "../src/screens/PlannerScreen";
import { palette } from "../src/theme/tokens";
import { EMPTY } from "../src/storage/store";
import { a, b, itinerary } from "./fixtures";
const mockPush = jest.fn(),
  mockUpdate = jest.fn(async () => {});
const mockApi = {
  viewportStops: jest.fn(async () => ({ stops: [] })),
  stop: jest.fn(async () => ({ stop: a })),
  departures: jest.fn(async () => ({
    departures: Array.from({ length: 50 }, (_, i) => ({
      route: "Synthetic " + i,
      trip_id: "fixture-" + i,
      service_date: "2026-11-26",
      stop_sequence: "1",
      scheduled_departure: 1795662000,
    })),
  })),
  routeInfo: jest.fn(async () => ({
    api_version: "1",
    route: {
      route_id: "fixture-route",
      route_short_name: "Fixture 1",
      route_long_name: "Fixture service",
    },
  })),
  routeTrips: jest.fn(async () => ({
    api_version: "1",
    trips: [
      {
        trip_id: "fixture-trip",
        route_id: "fixture-route",
        trip_headsign: "Fixture direction",
        direction_id: "1",
      },
    ],
    next_cursor: null,
  })),
  trip: jest.fn(async () => ({
    api_version: "1",
    trip: { trip_id: "fixture-trip" },
    stops: [
      { ...a, stop_sequence: "1", arrival_time: "25:30:00" },
      { ...b, stop_sequence: "2", arrival_time: "26:00:00" },
    ],
    next_cursor: null,
  })),
  stops: jest.fn(async (q: string) => ({
    api_version: "1",
    stops: [q === "Beta" ? b : a],
  })),
  routes: jest.fn(async () => ({
    api_version: "1",
    routes: [
      {
        route_id: "fixture-route",
        route_short_name: "Fixture 1",
        route_long_name: "Fixture service",
      },
    ],
    next_cursor: null,
  })),
  journeys: jest.fn(
    async (_params: Record<string, string>, _signal?: AbortSignal) => ({
      api_version: "1",
      itineraries: [itinerary],
    }),
  ),
  sources: jest.fn(async () => ({
    api_version: "1",
    feed: { healthy: false },
  })),
};
jest.mock("../src/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ id: "fixture-route" }),
}));
jest.mock("../src/hooks/query", () => ({
  useActiveScreen: () => true,
  useObservationClock: () => 1795662000,
  useDebounced: (x: unknown) => x,
}));
jest.mock("../src/hooks/runtime", () => ({
  useRuntime: () => ({
    colors: require("../src/theme/tokens").palette(false),
    configured: true,
    online: true,
    prefs: require("../src/storage/store").EMPTY,
    update: mockUpdate,
    api: mockApi,
    active: true,
    token: null,
    caps: { mode: "schedule" },
    setToken: jest.fn(),
    setApi: jest.fn(),
  }),
  queryClient: { clear: jest.fn(), invalidateQueries: jest.fn(async () => {}) },
}));
jest.mock("../src/map/selection", () => ({
  useMapSelection: () => ({ setGeometry: jest.fn() }),
}));
jest.mock("@react-native-community/datetimepicker", () => () => null);
const wrap = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider
    client={
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, gcTime: 0 },
          mutations: { retry: false, gcTime: 0 },
        },
      })
    }
  >
    {children}
  </QueryClientProvider>
);
beforeEach(() => jest.clearAllMocks());
test("accessible native button has Android touch target and invokes action", async () => {
  const action = jest.fn();
  const r = await render(<Button title="Plan journey" onPress={action} />);
  const button = r.getByRole("button", { name: "Plan journey" });
  await fireEvent.press(button);
  expect(action).toHaveBeenCalledTimes(1);
  expect(button.props.style.minHeight).toBeGreaterThanOrEqual(48);
});
test("map module failure produces functional native list fallback", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  const fail = jest.fn();
  function Broken(): React.ReactNode {
    throw Error("synthetic map failure");
  }
  const r = await render(
    <MapBoundary
      fallback={<Button title="Browse routes" onPress={mockPush} />}
      onFail={fail}
    >
      <Broken />
    </MapBoundary>,
  );
  await fireEvent.press(r.getByRole("button", { name: "Browse routes" }));
  expect(fail).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalled();
  error.mockRestore();
});
test("stop autocomplete requires explicit exact stop selection", async () => {
  const select = jest.fn();
  const r = await render(<StopSearch label="Origin" onSelect={select} />, {
    wrapper: wrap,
  });
  const field = r.getByLabelText("Origin");
  await fireEvent(field, "focus");
  await fireEvent.changeText(field, "Alpha");
  await waitFor(() =>
    expect(r.getByRole("button", { name: a.stop_name })).toBeTruthy(),
  );
  expect(select).not.toHaveBeenCalled();
  await fireEvent.press(r.getByRole("button", { name: a.stop_name }));
  expect(select).toHaveBeenCalledWith(a);
});
test("route list navigates with source route identifier", async () => {
  const r = await render(<RoutesScreen />, { wrapper: wrap });
  await waitFor(() =>
    expect(r.getByRole("button", { name: "Explore variant" })).toBeTruthy(),
  );
  await fireEvent.press(r.getByRole("button", { name: "Explore variant" }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/route/[id]",
    params: { id: "fixture-route" },
  });
});
test("journey form submits selected directional IDs and UTC departure, expands static steps", async () => {
  const r = await render(<PlannerScreen />, { wrapper: wrap });
  for (const [label, q, s] of [
    ["From", "Alpha", a],
    ["To", "Beta", b],
  ] as const) {
    const field = r.getByLabelText(label);
    await fireEvent(field, "focus");
    await fireEvent.changeText(field, q);
    await waitFor(() =>
      expect(r.getByRole("button", { name: s.stop_name })).toBeTruthy(),
    );
    await fireEvent.press(r.getByRole("button", { name: s.stop_name }));
  }
  await fireEvent.press(r.getByRole("button", { name: "Find bus journeys" }));
  await waitFor(() => expect(mockApi.journeys).toHaveBeenCalled());
  expect(mockApi.journeys.mock.calls[0][0]).toMatchObject({
    origin: a.stop_id,
    destination: b.stop_id,
    mode: "depart",
    rank: "arrival",
  });
  await waitFor(() =>
    expect(r.getByRole("button", { name: "See steps" })).toBeTruthy(),
  );
  await fireEvent.press(r.getByRole("button", { name: "See steps" }));
  expect(r.getByText(/Fixture A direction one → Fixture B/)).toBeTruthy();
  await fireEvent.press(r.getByRole("button", { name: "Save static journey" }));
  expect(mockUpdate).toHaveBeenCalled();
});
test("settings supports explicit theme changes and independent-service disclosure", async () => {
  const r = await render(<SettingsScreen />, { wrapper: wrap });
  await fireEvent.press(r.getByRole("button", { name: "dark" }));
  expect(mockUpdate).toHaveBeenCalledWith({ theme: "dark" });
  expect(r.getByText(/not an official TGSRTC/)).toBeTruthy();
  expect(r.getByRole("button", { name: "Clear all local data" })).toBeTruthy();
});

test("trip detail uses paginated exact route trips and ordered overnight GTFS calls", async () => {
  const r = await render(<RouteDetailScreen />, { wrapper: wrap });
  await waitFor(() => expect(r.getByText("1. " + a.stop_name)).toBeTruthy());
  expect(r.getByText(/25:30:00/)).toBeTruthy();
  await fireEvent.press(
    r.getByRole("button", { name: "Choose trip and travel direction" }),
  );
  expect(
    r.getByRole("button", { name: "Fixture direction · direction 1" }),
  ).toBeTruthy();
  await fireEvent.press(
    r.getByRole("button", { name: "Fixture direction · direction 1" }),
  );
  expect(mockApi.trip).toHaveBeenCalledWith(
    "fixture-trip",
    0,
    expect.anything(),
  );
});

test("map stays in a functional list view until validated configuration is available", async () => {
  const r = await render(<MapScreen />, { wrapper: wrap });
  expect(
    r.getByText(
      "Map unavailable. Bus routes and stops remain available below.",
    ),
  ).toBeTruthy();
  await fireEvent.press(r.getByRole("button", { name: "Browse routes" }));
  expect(mockPush).toHaveBeenCalledWith("/(tabs)/routes");
});
test("virtualized departures display published schedules and manual refresh", async () => {
  const r = await render(<StopDetailScreen />, { wrapper: wrap });
  await waitFor(() =>
    expect(r.getByText(/Synthetic 0 · scheduled/)).toBeTruthy(),
  );
  expect(
    r.getAllByText("Live prediction unavailable. Published schedule only.")
      .length,
  ).toBeLessThan(50);
  await fireEvent.press(r.getByRole("button", { name: "Refresh departures" }));
  await waitFor(() =>
    expect(mockApi.departures.mock.calls.length).toBeGreaterThan(1),
  );
});
