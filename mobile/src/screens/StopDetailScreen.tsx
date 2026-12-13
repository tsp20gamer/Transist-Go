import { FlatList, View } from "react-native";
import { useState, useEffect } from "react";
import { useLocalSearchParams } from "../navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Page, Card, Button, Txt, Notice, Loading } from "../components/ui";
import { useRuntime } from "../hooks/runtime";
import { useActiveScreen, useObservationClock } from "../hooks/query";
import { staticRequest } from "../services/api";
import { stop, records } from "../services/validation";
import {
  clock,
  providerPrediction,
  liveAllowed,
  refreshInterval,
} from "../logic/policy";
export default function StopDetailScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, prefs, update, caps, config, token, online, demo, archive, sourceKey, cloudScheduleConnected } = useRuntime();
  const active = useActiveScreen();
  const cache = useQueryClient();
  useEffect(() => {
    if (!active) {
      void cache.cancelQueries({ queryKey: ["live", "arrivals", id] });
      cache.removeQueries({ queryKey: ["live", "arrivals", id] });
    }
  }, [active, id, cache]);
  const live = liveAllowed(caps, token, active, active) && !!config && online;
  const now = useObservationClock(live);
  const [error, setError] = useState("");
  const data = useQuery({
    queryKey: ["stop", id, sourceKey],
    queryFn: async ({ signal }) => {
      const r = await staticRequest(
        "stop:" + id,
        () => api.stop(id, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return { ...r, stop: stop(r.stop) };
    },
    enabled: active,
  });
  const departures = useQuery({
    queryKey: ["departures", id, sourceKey],
    queryFn: async ({ signal }) => {
      const r = await staticRequest(
        "departures:" + id,
        () => api.departures(id, undefined, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      records(r.departures, 50);
      return r;
    },
    enabled: active,
  });
  const arrivals = useQuery({
    queryKey: ["live", "arrivals", id],
    queryFn: ({ signal }) => api.arrivals(id, signal),
    enabled: live,
    gcTime: 0,
    refetchInterval: (q) =>
      refreshInterval(
        live,
        Number(config?.polling.minimum_seconds || 30),
        q.state.fetchFailureCount,
      ),
    refetchIntervalInBackground: false,
  });
  const saved = prefs.favourites.some((f) => f.kind === "stop" && f.id === id);
  async function toggle() {
    if (!data.data) return;
    await update({
      favourites: saved
        ? prefs.favourites.filter((f) => !(f.kind === "stop" && f.id === id))
        : [
            ...prefs.favourites,
            { id, kind: "stop", name: data.data.stop.stop_name },
          ],
    });
  }
  return (
    <Page
      title={data.data?.stop.stop_name || "Bus stop"}
      subtitle="Choose the correct direction and boarding location."
      scroll={false}
    >
      <FlatList
        data={departures.data?.departures || []}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        keyExtractor={(d, i) =>
          String(d.trip_id) + ":" + String(d.stop_sequence) + ":" + i
        }
        extraData={live ? now : undefined}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {data.error && (
              <Notice error text={(data.error as Error).message} />
            )}
            {data.data && (
              <Button
                title={saved ? "Remove favourite" : "Favourite stop"}
                secondary
                onPress={() => void toggle().catch((e) => setError(e.message))}
              />
            )}
            {error && <Notice error text={error} />}
            {archive&&<Notice text="This offline stop reference does not have current departures." />}
            {!archive&&<Button
              title="Refresh departures"
              secondary
              onPress={() => void departures.refetch()}
            />}
            {departures.isFetching && <Loading />}
            {departures.error && (
              <Notice error text={(departures.error as Error).message} />
            )}
            {!archive && departures.data?.offline_reference && (
              <Notice text="Offline timetable reference. Original date/time still applies; past departures are not current arrivals." />
            )}
            {!archive && cloudScheduleConnected && Array.isArray(departures.data?.limitations) &&
              departures.data.limitations.filter((x): x is string=>typeof x==="string").slice(0,2).map(x=><Notice key={x} text={x}/>)}
            {!archive && departures.data && !departures.data.departures.length &&
              (!cloudScheduleConnected || departures.data.coverage_available===true || !Array.isArray(departures.data.limitations) || !departures.data.limitations.length) && (
              <Notice text={cloudScheduleConnected&&departures.data.coverage_available!==true?"No timetable departures returned for this stop and time.":"No scheduled departures in the next two hours."} />
            )}
          </View>
        }
        renderItem={({ item: d, index: i }) => {
          const p = live
            ? providerPrediction(
                arrivals.data?.arrivals.find(
                  (a) =>
                    a.trip_id === d.trip_id &&
                    a.service_date === d.service_date &&
                    String(a.stop_sequence) === String(d.stop_sequence),
                )?.provider_prediction,
                now,
              )
            : null;
          return (
            <View style={{ paddingVertical: 6 }}>
              <Card key={String(d.trip_id) + i}>
                <Txt bold>
                  {String(d.route)} · scheduled{" "}
                  {clock(Number(d.scheduled_departure))} IST
                </Txt>
                {p ? (
                  <>
                    <Txt>
                      Provider prediction {clock(p.predicted_arrival!)} IST
                    </Txt>
                    <Txt small muted>
                      GPS observed {clock(p.source_gps_timestamp!)} ·{" "}
                      {Math.floor(now - p.source_gps_timestamp!)}s old. Not a
                      guarantee.
                    </Txt>
                  </>
                ) : (
                  <Txt small muted>
                    Live prediction unavailable. Published schedule only.
                  </Txt>
                )}
              </Card>
            </View>
          );
        }}
        ListFooterComponent={
          <Notice text="TransitGo is independent and is not an official TGSRTC service. Contains data provided by TGSRTC · reclaim.city." />
        }
      />
    </Page>
  );
}
