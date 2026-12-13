import { SearchBoundary } from "../components/SearchBoundary";
import { useMemo, useState, useEffect } from "react";
import { FlatList, Modal, View } from "react-native";
import { useLocalSearchParams, useRouter } from "../navigation";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import {
  Page,
  Card,
  Button,
  Txt,
  Notice,
  Loading,
  Row,
} from "../components/ui";
import { useRuntime } from "../hooks/runtime";
import { useActiveScreen } from "../hooks/query";
import { staticRequest } from "../services/api";
import { nextCursor, transportId } from "../logic/search";
import { archivedRoute } from "../archive/client";
import { records, route, trip, stop, type Call } from "../services/validation";
import { useMapSelection } from "../map/selection";
import { suppliedGeometry } from "../logic/geometry";
import { bundledShape, hasBundledShape } from "../archive/shapes";
export default function RouteDetailScreen(): React.JSX.Element {
  return <SearchBoundary><Content /></SearchBoundary>;
}
function Content(): React.JSX.Element {
  const params = useLocalSearchParams<{ id: string }>();
  const id = transportId(params?.id) ? params.id : "";
  const { api, prefs, update, demo, archive, sourceKey, cloudScheduleConnected, caps } = useRuntime();
  const active = useActiveScreen();
  const router = useRouter();
  const { setGeometry } = useMapSelection();
  const [tripId, setTrip] = useState(""),
    [error, setError] = useState(""),
    [choosing, setChoosing] = useState(false);
  useEffect(() => setTrip(""), [id,sourceKey]);
  const data = useQuery({
    queryKey: ["route", id, sourceKey],
    queryFn: async ({ signal }) => {
      const r = await staticRequest(
        "route:metadata:" + id,
        () => api.routeInfo(id, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return { ...r, route: route(r.route as Record<string, unknown>) };
    },
    enabled: active && !!id,
  });
  const trips = useInfiniteQuery({
    queryKey: ["route-trips", id, sourceKey],
    initialPageParam: 0,
    maxPages: 3,
    queryFn: async ({ signal, pageParam }) => {
      const r = await staticRequest(
        `route:trips:${id}:${pageParam}`,
        () => api.routeTrips(id, pageParam, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return { ...r, trips: records(r.trips, 60).map(trip) };
    },
    getNextPageParam: (last, _all, prev) => nextCursor(last.next_cursor, prev),
    enabled: active && !!id,
  });
  const choices = useMemo(() => [...new Map((trips.data?.pages.flatMap(p => p.trips) || [])
    .filter(t => transportId(t.trip_id) && t.route_id === id).map(t => [t.trip_id,t])).values()], [trips.data,id]);
  useEffect(() => {
    if (!tripId && choices[0]) setTrip(choices[0].trip_id);
  }, [choices, tripId]);
  const calls = useInfiniteQuery({
    queryKey: ["trip", tripId, sourceKey],
    initialPageParam: 0,
    maxPages: 5,
    queryFn: async ({ signal, pageParam }) => {
      const r = await staticRequest(
        `trip:${tripId}:${pageParam}`,
        () => api.trip(tripId, pageParam, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return {
        ...r,
        stops: records(r.stops, 500).map(
          (s) =>
            ({
              ...stop(s),
              stop_sequence: String(s.stop_sequence),
              arrival_time: String(s.arrival_time || ""),
              departure_time: String(s.departure_time || ""),
            }) as Call,
        ),
      };
    },
    getNextPageParam: (last, _all, prev) => nextCursor(last.next_cursor, prev),
    enabled: active && !!tripId,
  });
  const stops = calls.data?.pages.flatMap((p) => p.stops) || [];
  const saved = prefs.favourites.some((f) => f.kind === "route" && f.id === id);
  async function favourite() {
    if (!data.data) return;
    await update({
      favourites: saved
        ? prefs.favourites.filter((f) => !(f.kind === "route" && f.id === id))
        : [
            ...prefs.favourites,
            { id, kind: "route", name: data.data.route.route_short_name },
          ],
    });
  }
  const bundled=!!id&&!!tripId&&hasBundledShape(id,tripId);
  const hasRouteMap=bundled||demo||(!archive&&(!cloudScheduleConnected||caps?.geometry_available===true));
  async function map() {
    try {
      if (stops.length < 2)
        throw Error("At least two verified stops are required.");
      if (calls.hasNextPage) throw Error("Load the remaining stops first.");
      if(bundled){
        const g=bundledShape(id,tripId,stops);
        if(!g?.features.length)throw Error("Published shape could not be loaded.");
        setGeometry(g);
        router.push("/(tabs)");
        return;
      }

      const r = await staticRequest(
        `geometry:${tripId}:${stops[0].stop_sequence}:${stops[stops.length - 1].stop_sequence}`,
        () =>
          api.geometry(
            id,
            tripId,
            Number(stops[0].stop_sequence),
            Number(stops[stops.length - 1].stop_sequence),
          ),
        undefined,
        demo||archive,
        sourceKey,
      );
      const g = suppliedGeometry([r]);
      if (!g.features.length)
        throw Error("Verified shape geometry unavailable.");
      setGeometry(g);
      router.push("/(tabs)");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const published = data.data?.route ?? archivedRoute(id);
  return (
    <Page
      title={published?.route_short_name || "Bus route"}
      subtitle={published?.route_long_name}
      scroll={false}
    >
      <FlatList
        data={stops}
        style={{ flex: 1 }}
        removeClippedSubviews={false}
        keyExtractor={(s, i) => s.stop_id + ":" + s.stop_sequence + ":" + i}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {!id && <Notice text="This route ID isn’t available. Go back and try another result." />}
            {data.isFetching && <Loading />}
            {data.error && (
              <Notice error text={(data.error as Error).message} />
            )}
            {data.data && (
              <>
                <Row>
                  <Button
                    title={saved ? "Remove favourite" : "Favourite route"}
                    secondary
                    onPress={() =>
                      void favourite().catch((e) => setError(e.message))
                    }
                  />
                  <Button
                    title="Show route map"
                    secondary
                    disabled={!hasRouteMap||!stops.length}
                    onPress={() => void map()}
                  />
                </Row>
                <Txt bold>Trips & travel directions</Txt>
                <Notice text={archive?"One published stop pattern per available direction. It does not show departure times.":"Each item is an actual trip in this route variant. Direction is unavailable when the source does not supply it."} />
                <Button
                  title="Choose trip and travel direction"
                  secondary
                  onPress={() => setChoosing(true)}
                />
                <Txt small muted>
                  {tripId || "Select a trip"}
                </Txt>
                <Modal
                  visible={choosing}
                  animationType="slide"
                  onRequestClose={() => setChoosing(false)}
                >
                  <Page title="Choose your direction" scroll={false}>
                    <Button
                      title="Close trip selection"
                      onPress={() => setChoosing(false)}
                    />
                    {trips.error && (
                      <Notice error text={(trips.error as Error).message} />
                    )}
                    <FlatList
                      data={choices}
                      keyExtractor={(t) => t.trip_id}
                      renderItem={({ item: t }) => (
                        <Button
                          title={`${t.trip_headsign || t.trip_id} · direction ${t.direction_id || "unavailable"}`}
                          secondary={tripId !== t.trip_id}
                          onPress={() => {
                            setTrip(t.trip_id);
                            setChoosing(false);
                          }}
                        />
                      )}
                      ListFooterComponent={
                        trips.hasNextPage ? (
                          <Button
                            title={archive?"Load more stop patterns":"Load more scheduled trips"}
                            secondary
                            onPress={() => void trips.fetchNextPage()}
                          />
                        ) : undefined
                      }
                    />
                  </Page>
                </Modal>
              </>
            )}
            {error && <Notice error text={error} />}
            {calls.isFetching && <Loading />}
            {trips.error && <Notice error text="Published trips are unavailable for this route right now." />}
            {calls.error && (
              <Notice error text={(calls.error as Error).message} />
            )}
            <Txt bold>{archive?"Ordered stops · offline reference":"Ordered scheduled stops"}</Txt>
          </View>
        }
        renderItem={({ item: s }) => (
          <View style={{ paddingVertical: 6 }}>
            <Card>
              <Txt bold>
                {s.stop_sequence}. {s.stop_name}
              </Txt>
              <Txt small muted>
                Published arrival {s.arrival_time || "unavailable"} · GTFS
                service-day time, may exceed 24:00
              </Txt>
              <Button
                title="Departures at this stop"
                secondary
                onPress={() =>
                  router.push({
                    pathname: "/stop/[id]",
                    params: { id: s.stop_id },
                  })
                }
              />
            </Card>
          </View>
        )}
        ListFooterComponent={
          <View style={{ gap: 12 }}>
            {calls.hasNextPage && (
              <Button
                title="Load remaining stops"
                secondary
                onPress={() => void calls.fetchNextPage()}
              />
            )}
            {(data.data?.offline_reference ||
              calls.data?.pages.some((p) => p.offline_reference)) && (
              <Notice text="Previously retrieved static reference · expires after 24 hours." />
            )}
          </View>
        }
      />
    </Page>
  );
}
