import LocalPlanner from "../archive/LocalPlanner";
import {DEMO} from '../demo/client';
import { useState, useRef, useEffect } from "react";
import { View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "../navigation";
import { oneShotLocation } from "../services/location";
import { records, stop } from "../services/validation";
import type {
  StopRecord,
  JourneyItinerary,
  JourneyResponse,
} from "../../../shared/contracts";
import {
  Page,
  Card,
  Button,
  Txt,
  Notice,
  Row,
  Loading,
} from "../components/ui";
import { StopSearch } from "../components/StopSearch";
import { useActiveScreen } from "../hooks/query";
import { useRuntime } from "../hooks/runtime";
import { staticRequest } from "../services/api";
import { journey } from "../services/validation";
import { clock, duration, staticJourney } from "../logic/policy";
import { suppliedGeometry } from "../logic/geometry";
import { useMapSelection } from "../map/selection";
export default function PlannerScreen(): React.JSX.Element {
  const {archive,cloudScheduleConnected,caps,sourceKey}=useRuntime();
  return archive||(cloudScheduleConnected&&caps?.schedule_routing!==true)?<LocalPlanner key={sourceKey}/>:<TimetablePlanner key={sourceKey}/>;
}
function TimetablePlanner(): React.JSX.Element {
  const { api, prefs, update, active, configured,demo,sourceKey,cloudScheduleConnected,caps } = useRuntime();
  const directOnly=cloudScheduleConnected&&caps?.direct_only!==false;
  const noGeometry=cloudScheduleConnected&&caps?.geometry_available!==true;
  const focused = useActiveScreen();
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!focused) request.current?.abort();
    return () => request.current?.abort();
  }, [focused]);
  const { setGeometry } = useMapSelection();
  const router = useRouter();
  const [from, setFrom] = useState<StopRecord>(),
    [to, setTo] = useState<StopRecord>(),
    [mode, setMode] = useState("now"),
    [date, setDate] = useState(new Date()),
    [picker, setPicker] = useState<"date" | "time" | null>(null),
    [rank, setRank] = useState("arrival"),
    [transfers, setTransfers] = useState(3),
    [expanded, setExpanded] = useState<string | null>(null),
    [error, setError] = useState("");
  const [nearby, setNearby] = useState<StopRecord[]>([]),
    [locating, setLocating] = useState(false);
  const focusRef = useRef(focused);
  focusRef.current = focused;
  useEffect(() => {
    if (!focused) setNearby([]);
  }, [focused]);
  async function nearbyOrigin() {
    setLocating(true);
    try {
      const p = await oneShotLocation();
      if (!focusRef.current) return;
      request.current?.abort();
      request.current = new AbortController();
      const r = await api.nearby(p.lat, p.lon, request.current.signal);
      if (focusRef.current) setNearby(records(r.stops, 40).map(stop));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLocating(false);
    }
  }
  const search = useMutation({
    networkMode: demo ? "always" : "offlineFirst",
    mutationFn: async () => {
      if (!from || !to || from.stop_id === to.stop_id)
        throw Error("Choose two different exact directional stops.");
      request.current?.abort();
      request.current = new AbortController();
      const signal = request.current.signal;
      const when =
        mode === "now" ? new Date().toISOString() : date.toISOString();
      const params = {
        origin: from.stop_id,
        destination: to.stop_id,
        when,
        mode: mode === "arrive" ? "arrive" : "depart",
        max_transfers: String(directOnly?0:transfers),
        rank,
      };
      const key = "journey:" + JSON.stringify(params);
      const result = await staticRequest(
        key,
        () => api.journeys(params, signal),
        signal,
        demo,
        sourceKey,
      );
      journey(result);
      await update({
        recents: [
          { from, to },
          ...prefs.recents.filter(
            (x) =>
              x.from.stop_id !== from.stop_id || x.to.stop_id !== to.stop_id,
          ),
        ].slice(0, 8),
      });
      return result;
    },
  });
  function loadDemo(){setFrom(DEMO.stops[0]);setTo(DEMO.stops[DEMO.stops.length-1]);setDate(new Date(DEMO.provenance.reference_when));setMode('later');}
  useEffect(()=>{request.current?.abort();search.reset();if(demo)loadDemo();else{setFrom(undefined);setTo(undefined);}},[demo]);
  async function showMap(j: JourneyItinerary) {
    setError("");
    try {
      request.current?.abort();
      request.current = new AbortController();
      const signal = request.current.signal;
      const parts = await Promise.all(
        j.legs.map((l) =>
          staticRequest(
            `geometry:${l.trip_id}:${l.from_sequence}:${l.to_sequence}`,
            () =>
              api.geometry(
                l.route_id,
                l.trip_id,
                l.from_sequence,
                l.to_sequence,
                signal,
              ),
            signal,
            demo,
        sourceKey,
          ),
        ),
      );
      const geometry = suppliedGeometry(parts);
      if (!geometry.features.length)
        throw Error(
          "Supplied route geometry is unavailable or inconsistent. No straight-line route will be invented.",
        );
      setGeometry(geometry);
      router.push("/(tabs)");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function save(j: JourneyItinerary) {
    try {
      await update({
        journeys: [
          { value: staticJourney(j), savedAt: Date.now() },
          ...prefs.journeys.filter((x) => x.value.id !== j.id),
        ].slice(0, 6),
      });
      setError(
        "Saved a dated static journey reference. Predictions are excluded.",
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Page
      title="Good journeys\nstart here."
      subtitle="Published bus schedules · times always in IST."
    >
      {demo&&<Button title="Load archived sample journey" secondary onPress={loadDemo}/>}
      {directOnly&&<Notice text="Direct trips only. Dates and times are published schedules, not live bus arrivals."/>}
      <Card>
        <Button
          title={locating ? "Finding stops…" : "Choose origin near my location"}
          secondary
          disabled={locating || !focused ||demo}
          onPress={() => void nearbyOrigin()}
        />
        {nearby.slice(0, 6).map((s) => (
          <Button
            key={s.stop_id}
            title={s.stop_name}
            secondary
            onPress={() => {
              setFrom(s);
              setNearby([]);
            }}
          />
        ))}
        <StopSearch
          label="From"
          value={from}
          onSelect={setFrom}
          onClear={() => setFrom(undefined)}
        />
        <Button
          title="Swap stops"
          secondary
          disabled={!from || !to}
          onPress={() => {
            setFrom(to);
            setTo(from);
          }}
        />
        <StopSearch
          label="To"
          value={to}
          onSelect={setTo}
          onClear={() => setTo(undefined)}
        />
        <Row>
          <Button
            title="Home"
            secondary
            disabled={!prefs.home}
            onPress={() => setTo(prefs.home)}
          />
          <Button
            title="Save as Home"
            secondary
            disabled={!to}
            onPress={() =>
              void update({ home: to }).catch((e) => setError(e.message))
            }
          />
          <Button
            title="Work"
            secondary
            disabled={!prefs.work}
            onPress={() => setTo(prefs.work)}
          />
          <Button
            title="Save as Work"
            secondary
            disabled={!to}
            onPress={() =>
              void update({ work: to }).catch((e) => setError(e.message))
            }
          />
        </Row>
      </Card>
      <Row>
        {[
          ["now", "Depart now"],
          ["later", "Depart later"],
          ["arrive", "Arrive by"],
        ].map(([v, title]) => (
          <Button
            key={v}
            title={title}
            secondary={mode !== v}
            onPress={() => setMode(v)}
          />
        ))}
      </Row>
      {mode !== "now" && (
        <Card>
          <Txt>
            {date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
          </Txt>
          <Row>
            <Button
              title="Choose date"
              secondary
              onPress={() => setPicker("date")}
            />
            <Button
              title="Choose time"
              secondary
              onPress={() => setPicker("time")}
            />
          </Row>
          {picker && (
            <DateTimePicker
              mode={picker}
              value={date}
              timeZoneName="Asia/Kolkata"
              onChange={(event, value) => {
                setPicker(null);
                if (event.type !== "dismissed" && value) setDate(value);
              }}
            />
          )}
        </Card>
      )}
      {!directOnly&&<Row>
        <Button
          title="Fastest"
          secondary={rank !== "arrival"}
          onPress={() => setRank("arrival")}
        />
        <Button
          title="Fewest transfers"
          secondary={rank !== "transfers"}
          onPress={() => setRank("transfers")}
        />
        <Button
          title={
            transfers === 0 ? "Direct only" : `Up to ${transfers} transfers`
          }
          secondary
          onPress={() =>
            setTransfers(
              transfers === 0
                ? 1
                : transfers === 1
                  ? 3
                  : transfers === 3
                    ? 4
                    : 0,
            )
          }
        />
      </Row>}
      <Button
        title={search.isPending ? "Finding connections…" : "Find bus journeys"}
        disabled={!from || !to || search.isPending || !active || !configured}
        onPress={() => {
          setError("");
          search.mutate();
        }}
      />
      {search.isPending && <Loading />}
      {search.error && <Notice error text={(search.error as Error).message} />}
      {error && <Notice text={error} />}
      {search.data?.offline_reference && (
        <Notice text="Offline saved timetable reference. Dates may be past; actual operation and arrivals are unavailable." />
      )}
      {search.data && !search.data.itineraries.length && (
        <Notice text="No valid bus journey found for these exact stops and date. Try another platform or departure time; nearby stops are not automatically valid transfers." />
      )}
      {search.data?.itineraries.map((j) => (
        <Card key={j.id}>
          <Txt bold>
            {duration(j.duration_seconds)} · {j.transfers} transfer
            {j.transfers === 1 ? "" : "s"}
          </Txt>
          <Txt>
            {clock(j.departure)} → {clock(j.arrival)} IST
          </Txt>
          <Txt>{j.legs.map((l) => l.route).join("  →  ")}</Txt>
          <Txt small muted>
            Ride {duration(j.in_vehicle_seconds)} · wait{" "}
            {duration(j.initial_wait_seconds + j.transfer_wait_seconds)} ·
            published schedule
          </Txt>
          <Button
            title={expanded === j.id ? "Collapse itinerary" : "See steps"}
            secondary
            onPress={() => setExpanded(expanded === j.id ? null : j.id)}
          />
          {expanded === j.id &&
            j.legs.map((l, i) => (
              <View
                key={l.trip_id + ":" + i}
                style={{ gap: 6, paddingVertical: 8 }}
              >
                {i > 0 && (
                  <Notice
                    text={`Change at the exact same GTFS stop. Wait ${duration((Date.parse(l.departure) - Date.parse(j.legs[i - 1].arrival)) / 1000)}.`}
                  />
                )}
                <Txt bold>
                  {l.route} · {clock(l.departure)}–{clock(l.arrival)}
                </Txt>
                <Txt>
                  {l.from.stop_name} → {l.to.stop_name}
                </Txt>
                <Txt small muted>
                  Service date {l.service_date} · scheduled, not proof of actual
                  operation.
                </Txt>
              </View>
            ))}
          <Row>
            <Button
              title="View journey map"
              disabled={noGeometry}
              secondary
              onPress={() => void showMap(j)}
            />
            <Button
              title="Save static journey"
              secondary
              onPress={() => void save(j)}
            />
          </Row>
        </Card>
      ))}
      {!!prefs.recents.length && (
        <Card>
          <Txt bold>Recent searches</Txt>
          {prefs.recents.map((r, i) => (
            <Button
              key={r.from.stop_id + r.to.stop_id + i}
              title={`${r.from.stop_name} → ${r.to.stop_name}`}
              secondary
              onPress={() => {
                setFrom(r.from);
                setTo(r.to);
              }}
            />
          ))}
        </Card>
      )}
      <Notice text={directOnly?"Transfers and walking directions are not included. A timetable does not guarantee a bus is operating.":"Same-stop transfers only. No invented fares, walking paths or route connections. A timetable does not guarantee a bus is operating."} />
    </Page>
  );
}
