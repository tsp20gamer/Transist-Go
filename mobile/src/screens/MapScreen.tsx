import { SearchBoundary } from "../components/SearchBoundary";
import {LocationSettings} from "../components/LocationSettings";
import {DEMO,DEMO_NOTICE} from '../demo/client';
import {suppliedGeometry} from '../logic/geometry';
import React, { useEffect, useState, useRef, useMemo, Suspense } from "react";
import { View, FlatList, Keyboard, Modal, ScrollView, useWindowDimensions } from "react-native";
import { useRouter } from "../navigation";
import { useQuery } from "@tanstack/react-query";
import { useRuntime, queryClient } from "../hooks/runtime";
import {
  useActiveScreen,
  useDebounced,
  useObservationClock,
} from "../hooks/query";
import {
  INITIAL_BOUNDS, HYDERABAD,
  liveAllowed,
  refreshInterval,
  clock,
  observationAge,
} from "../logic/policy";
import {
  records,
  stop,
  route,
  vehicles as validateVehicles,
} from "../services/validation";
import type { StopRecord, VehiclePosition } from "../../../shared/contracts";
import { archivedRoute, archivedLivePattern } from "../archive/client";
import { bundledShape } from "../archive/shapes";
import { nextBusStop } from "../logic/nextBusStop";
import { liveBusLabel, matchingLiveBuses, MAX_SEARCH_LENGTH, searchHits, searchTerm, transportId } from "../logic/search";
import { publicPositions } from "../services/publicLive";
import { oneShotLocation } from "../services/location";
import { mapDepartures } from "../logic/mapDepartures";
import { useMapSelection } from "../map/selection";
import { MapBoundary } from "../map/MapBoundary";
import {
  Page,
  Button,
  Card,
  Txt,
  Notice,
  Field,
  Row,
  Loading,
} from "../components/ui";
import NativeMap from "../map/NativeMapLazy";
import {mapMode, STREET_ATTRIBUTION, TELANGANA_CENTER, TELANGANA_BOUNDS} from "../map/basemap";
export default function MapScreen(): React.JSX.Element {
  const { height } = useWindowDimensions();
  const allowLocation = useRef(false);
  const router = useRouter();
  const {
    api,demo,archive,publicLive,sourceKey,
    caps,
    config,
    token,
    colors: c,
    configured,
    online,
  } = useRuntime();
  const publicMode = !demo && !!publicLive;
  const focused = useActiveScreen(!publicMode);
  allowLocation.current = focused;
  const { geometry, setGeometry } = useMapSelection();
  const lastBusRoute = useRef<typeof geometry>(null);
  const previousDemo=useRef(demo);
  useEffect(()=>{if(demo&&(!geometry||previousDemo.current!==demo))setGeometry(suppliedGeometry([DEMO.geometries['1:9']]));else if(!demo&&previousDemo.current)setGeometry(null);previousDemo.current=demo;},[demo]);

  const [bounds, setBounds] = useState(INITIAL_BOUNDS),
    [scope, setScope] = useState<"Hyderabad" | "Telangana">("Hyderabad"),
    [zoom, setZoom] = useState(11),
    [center, setCenter] = useState<[number, number] | null>(null),
    [failed, setFailed] = useState(false),
    [streetFailed,setStreetFailed]=useState(false),
    [streetRequested,setStreetRequested]=useState(true),
    [stopsVisible,setStopsVisible]=useState(true),
    [busesVisible,setBusesVisible]=useState(true),
    [selectedStop,setSelectedStop]=useState<StopRecord|null>(null),
    [layersOpen,setLayersOpen]=useState(false),
    [query, setQuery] = useState(""),
    [searchOpen, setSearchOpen] = useState(false),
    [selectedSnapshot, setSelectedSnapshot] = useState<VehiclePosition | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [older, setOlder] = useState(false),
    [notice, setNotice] = useState(""),
    [locating, setLocating] = useState(false);
  const mode=mapMode({online,demo,streetRequested,streetFailed});
  const viewportCenter:[number,number]=Number.isFinite(bounds[0]+bounds[1]+bounds[2]+bounds[3])?[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2]:HYDERABAD;
  const handleMapFailure=()=>{if(mode==="street")setStreetFailed(true);else setFailed(true);};
  const debounced = useDebounced(searchTerm(query)),
    bbox = useDebounced(bounds.map((x, i) => {
      if (!publicMode) return x.toFixed(3);
      // Public requests use a coarse grid; the phone's exact location stays in the map view.
      const limit = i % 2 ? 90 : 180;
      const snapped = (i < 2 ? Math.floor(x * 20) : Math.ceil(x * 20)) / 20;
      return Math.max(-limit, Math.min(limit, snapped)).toFixed(2);
    }).join(","), 400);
  const live = online && (publicMode ? focused : liveAllowed(caps, token, focused, focused) && !!config);
  const stops = useQuery({
    queryKey: ["viewport-stops", bbox, sourceKey],
    queryFn: async ({ signal }) => {
      const r = await api.viewportStops(bbox, signal);
      return { ...r, stops: records(r.stops, 200).map(stop) };
    },
    enabled: focused && configured && stopsVisible,
    gcTime: 0,
  });
  const bus = useQuery({
    queryKey: ["live", publicMode ? "publicLive" : "pilot", bbox, older],
    queryFn: async ({ signal }) => {
      if (publicMode && publicLive) return publicPositions(publicLive,bbox,signal);
      const r = await api.positions(
        {
          bbox,
          limit: "1000",
          categories: older ? "LIVE,DELAYED,STALE,LAST KNOWN,UNKNOWN" : "LIVE",
        },
        signal,
      );
      return { ...r, vehicles: validateVehicles(r.vehicles), enabled:true, truncated:false, feed_time:null };
    },
    enabled: live,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: (q) =>
      refreshInterval(
        live,
        publicMode ? 30 : Number(config?.polling.minimum_seconds || 30),
        q.state.fetchFailureCount,
      ),
    refetchIntervalInBackground: false,
  });
  const now = useObservationClock(live || (focused && !!selectedStop));
  const stopDepartures = useQuery({
    queryKey: ["map-stop-departures",selectedStop?.stop_id,sourceKey],
    queryFn: async ({signal}) => {
      const data = await api.departures(selectedStop!.stop_id,undefined,signal);
      return { offline: data.offline_reference === true, rows: records(data.departures,50) };
    },
    enabled: focused && configured && online && !archive && !demo && !!selectedStop,
    gcTime: 0,
    staleTime: 15000,
    retry: false,
  });
  const upcoming = !stopDepartures.data?.offline && online
    ? mapDepartures(stopDepartures.data?.rows || [],now) : [];

  const search = useQuery({
    queryKey: ["map-search", debounced, live, sourceKey],
    queryFn: async ({ signal }) => {
      const r = configured ? await api.search(debounced, "all", 0, signal) : {items:[]};
      const v = live && !publicMode
        ? await api.search(debounced, "vehicles", 0, signal)
        : { items: [] };
      return [...searchHits(r.items), ...searchHits(v.items)];
    },
    enabled: searchOpen && focused && configured && debounced.length >= 2,
    gcTime: 30000,
  });
  const detail = useQuery({
    queryKey: ["live", "vehicle", selected],
    queryFn: ({ signal }) => api.vehicle(selected!, signal),
    enabled: live && !publicMode && !!selected,
    gcTime: 0,
  });
  const shownVehicles = useMemo(() => live && (!publicMode || !bus.error)
    ? (bus.data?.vehicles||[]).filter(v=>!publicMode||observationAge(v.timestamp,now).freshness==="LIVE") : [],
    [live, publicMode, bus.error, bus.data, now]);
  const searchSettled = debounced.length >= 2 && debounced === searchTerm(query);
  const liveResults = useMemo(() => searchOpen && searchSettled && publicMode
    ? matchingLiveBuses(shownVehicles,debounced) : [], [searchOpen,searchSettled,publicMode,shownVehicles,debounced]);
  const displayVehicle = publicMode
    ? shownVehicles.find(v=>v.id===selected) ?? (selectedSnapshot?.id===selected ? selectedSnapshot : null)
    : detail.data?.vehicle;
  const routeId = transportId(displayVehicle?.route_id) ? displayVehicle.route_id : null;
  const matchedRoute = useMemo(() => publicMode ? archivedRoute(routeId) : null, [publicMode,routeId]);
  const liveRouteGeometry = useMemo(() => {
    if (!publicMode || !routeId) return null;
    const pattern = archivedLivePattern(routeId);
    return pattern ? bundledShape(routeId,pattern.tripId,pattern.stops) : null;
  }, [publicMode,routeId]);
  const nextStop = useMemo(() => {
    const line=liveRouteGeometry?.features[0]?.geometry.coordinates;
    const calls=liveRouteGeometry?.stops;
    if (!line||!calls||!displayVehicle||!live||bus.error) return null;
    return nextBusStop(displayVehicle,now,line,calls);
  },[liveRouteGeometry,displayVehicle,live,now,bus.error]);
  const closeVehicle = () => { setSelected(null); setSelectedSnapshot(null); };
  const selectVehicle = (id: string) => {
    if (!transportId(id)) return;
    const snapshot = shownVehicles.find(v => v.id === id);
    if (publicMode && !snapshot) return;
    if (publicMode) {
      const id = snapshot?.route_id;
      const pattern = transportId(id) ? archivedLivePattern(id) : null;
      const path = pattern && id ? bundledShape(id,pattern.tripId,pattern.stops) : null;
      // Avoid leaving a previous bus's line on screen for a bus with no verified pattern.
      if(path?.features.length){lastBusRoute.current=path;setGeometry(path);}
      else if(lastBusRoute.current && geometry===lastBusRoute.current){lastBusRoute.current=null;setGeometry(null);}
    }
    setSelectedStop(null);
    setLayersOpen(false);
    setSelectedSnapshot(snapshot ?? null);
    setSelected(id);
  };
  const selectStop = (id:string) => {
    if (!transportId(id)) return;
    const record = [...(stops.data?.stops || []),...(geometry?.stops || [])].find(item=>item.stop_id===id);
    if (!record) return;
    closeVehicle();
    setLayersOpen(false);
    setSelectedStop(record);
  };
  const closeSearch = () => { Keyboard.dismiss(); setSearchOpen(false); setQuery(""); };
  const feedTime = bus.data?.feed_time;
  const freshFeed = !!feedTime && observationAge(feedTime, now).freshness === "LIVE";
  const feedStatus = !online ? "Offline · live buses hidden"
    : bus.error ? "Live bus feed unavailable"
    : bus.isPending ? "Checking live buses…"
    : !bus.data?.enabled ? "Live bus feed is switched off"
    : !freshFeed
      ? "Live feed delayed · no fresh update"
      : !shownVehicles.length ? "No live buses in this area"
      : `${shownVehicles.length}${bus.data.truncated ? "+" : ""} fresh bus position${shownVehicles.length === 1 ? "" : "s"}`;
  useEffect(()=>{closeVehicle();},[publicLive]);
  useEffect(() => {
    if (!focused) {
      queryClient.cancelQueries({
        predicate: (q) =>
          ["live", "viewport-stops", "map-search"].includes(
            String(q.queryKey[0]),
          ),
      });
      queryClient.removeQueries({ queryKey: ["live"] });
      closeVehicle();
      setSelectedStop(null);
      setLayersOpen(false);
      setSearchOpen(false);
      setQuery("");
      setCenter(null);
      setNotice("");
    }
  }, [focused]);
  const locate = async () => {
    if (!focused || demo || locating) return;
    setLocating(true);
    setCenter(null);
    setNotice("Finding your location…");
    try {
      const p = await oneShotLocation();
      if (!allowLocation.current) return;
      setCenter([p.lon, p.lat]);
      setZoom(14);
      setNotice(
        failed
          ? "Location found, but the map isn’t loaded. Tap Retry native map."
          : `Blue dot: your location. Accuracy ${p.accuracy ? Math.round(p.accuracy) + " m" : "unavailable"}.`,
      );
    } catch (e) {
      if (allowLocation.current) setNotice((e as Error).message);
    } finally {
      setLocating(false);
    }
  };
  const fallback = (
    <View style={{ padding: 18, gap: 10, flex: 1 }}>
      <Notice text="Map unavailable. Bus routes and stops remain available below." />
      <Button
        title="Retry native map"
        secondary
        onPress={() => {
          setFailed(false);
          void queryClient.invalidateQueries({ queryKey: ["config"] });
        }}
      />
      <Button
        title="Browse routes"
        onPress={() => router.push("/(tabs)/routes")}
      />
      <FlatList
        data={stops.data?.stops || []}
        keyExtractor={(s) => s.stop_id}
        renderItem={({ item }) => (
          <Button
            title={item.stop_name}
            secondary
            onPress={() =>
              router.push({
                pathname: "/stop/[id]",
                params: { id: item.stop_id },
              })
            }
          />
        )}
      />
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 8, gap: 7 }}>
        {demo&&<Notice text={DEMO_NOTICE}/>}
        <Row>
          <View style={{flex: 1, minWidth: 115}}><Txt small bold>
            {publicMode ? feedStatus : live
              ? "Private evaluation · reported GPS"
              : "Published schedules · bus only"}
          </Txt>{publicMode && online && !bus.error && bus.data?.enabled && freshFeed && feedTime ? (
            <Txt small muted>GPS update {clock(feedTime,true)} IST</Txt>
          ) : null}</View>
          <Button
            title={scope === "Hyderabad" ? "View Telangana" : "View Hyderabad"}
            secondary
            onPress={() => {
              setScope(scope === "Hyderabad" ? "Telangana" : "Hyderabad");
              setCenter(null);
              closeVehicle();
              setSelectedStop(null);
              setBounds(scope === "Hyderabad" ? TELANGANA_BOUNDS : INITIAL_BOUNDS);
              setZoom(scope === "Hyderabad" ? 7 : 11);
            }}
          />
        </Row>
        <Button title="Find a route, stop or live bus" secondary onPress={() => setSearchOpen(true)} />
        {!publicMode && !online && !demo && (
          <Notice text="Offline · live positions hidden. Saved static references remain available." />
        )}
        {notice && <Notice text={notice} />}
        <LocationSettings message={notice} onError={setNotice} />
      </View>
      {!configured && !publicMode && (
        <Button
          title="Connect your backend"
          onPress={() => router.push("/settings")}
        />
      )}
      <MapBoundary
        key={failed ? "failed" : "native"}
        onFail={() => setFailed(true)}
        fallback={fallback}
      >
        {failed ? (
          fallback
        ) : !focused ? (
          <Notice text="Map paused. Static routes and saved data remain available." />
        ) : (
          <Suspense fallback={<Loading />}>
            <NativeMap
              key={mode+":"+scope}
              stops={stopsVisible?stops.data?.stops || []:[]}
              vehicles={busesVisible?shownVehicles:[]}
              stopsVisible={stopsVisible}
              highlightedStop={stopsVisible ? selectedStop ?? nextStop?.stop ?? null : null}
              now={now}
              geometry={geometry}
              mode={mode}
              initialCenter={scope === "Telangana" ? TELANGANA_CENTER : viewportCenter}
              scope={scope}
              center={center}
              zoom={zoom}
              onBounds={setBounds}
              onZoom={setZoom}
              onStop={selectStop}
              onVehicle={selectVehicle}
              onFail={handleMapFailure}
            />
          </Suspense>
        )}
      </MapBoundary>
      <View style={{ paddingHorizontal: 10, paddingVertical: 7, gap: 5 }}>
        <Row>
          <Button
            title="+"
            label="Zoom in"
            secondary
            onPress={() => setZoom(Math.min(18, zoom + 1))}
          />
          <Button
            title="−"
            label="Zoom out"
            secondary
            onPress={() => setZoom(Math.max(5, zoom - 1))}
          />
          <Button title={locating ? "…" : "⌖"} label={locating ? "Finding location…" : "My location"} disabled={demo || !focused || locating} secondary onPress={() => void locate()} />
          <Button title="Layers" label={layersOpen?"Hide layers":"Layers"} secondary onPress={()=>{closeVehicle();setSelectedStop(null);setLayersOpen(!layersOpen);}}/>
          {geometry && (
            <Button
              title="Clear route"
              secondary
              onPress={() => setGeometry(null)}
            />
          )}
        </Row>
        {layersOpen&&<Row>
          {!demo&&<Button title={mode==="street"?"Use stops-only map":"Use street map"} secondary disabled={!online} onPress={()=>{setStreetRequested(mode!=="street");setStreetFailed(false);setFailed(false);}}/>}
          <Button title={stopsVisible?"Hide stops":"Show stops"} secondary onPress={()=>{setSelectedStop(null);setStopsVisible(!stopsVisible);}}/>
          <Button title={busesVisible?"Hide buses":"Show buses"} secondary onPress={()=>{closeVehicle();setBusesVisible(!busesVisible);}}/>
        </Row>}
        {streetFailed&&streetRequested&&online&&<Notice text="Street map couldn’t load. Stops are still available. Tap Layers to retry."/>}
        {live && !publicMode && (
          <Button
            title={older ? "Show recent only" : "Include older observations"}
            secondary
            onPress={() => setOlder(!older)}
          />
        )}
        {!publicMode && stops.data?.truncated && (
          <Txt small muted>
            Showing {stops.data.stops.length} stops. Zoom in for a smaller area.
          </Txt>
        )}
        {!publicMode && bus.error && (
          <Notice text="Live feed unavailable. Route and stop search still works." />
        )}
        {publicMode && (busesVisible ? <Txt small bold>Orange bus icons · Tap bus + to zoom in</Txt> : <Txt small muted>Bus icons hidden · Show buses in Layers</Txt>)}
        <Txt small muted>
          {demo?"Archived demo · no street tiles or GPS.":mode==="street"?STREET_ATTRIBUTION:"Stops-only map · no street tiles."}{publicMode?" · Live GPS: reclaim.city":stopsVisible?" · Green: stops":""}
        </Txt>
      </View>
      <Modal visible={searchOpen} animationType="none" onRequestClose={closeSearch}>
        {searchOpen ? (
          <SearchBoundary><Page title="Find a bus" subtitle="Search route numbers, stop names or live buses in this map area." scroll={false}>
            <Row><Button title="Close search" secondary onPress={closeSearch} /></Row>
            <Field label="Find a route, stop or bus" value={query} onChangeText={setQuery}
              placeholder="Try 277D or a stop name" maxLength={MAX_SEARCH_LENGTH}
              returnKeyType="search" onSubmitEditing={Keyboard.dismiss} />
            <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:8,paddingBottom:20}}>
              {searchTerm(query).length < 2 && <Notice text="Enter at least two characters to search." />}
              {searchSettled && liveResults.length > 0 && <Txt bold>Live buses in this map area</Txt>}
              {liveResults.map(v => <Button key={v.id} title={liveBusLabel(v)} secondary onPress={()=>{
                closeSearch(); selectVehicle(v.id);
              }}/>)}
              {searchSettled && search.isFetching && <Loading />}
              {searchSettled && search.error && <Notice text="Route and stop search is unavailable. Try again or use the Routes tab." error />}
              {searchSettled && (search.data ?? []).slice(0,12).map(item => (
                <Button key={item.kind+":"+item.id} title={item.name} secondary onPress={()=>{
                  closeSearch();
                  if(item.kind==="vehicle") selectVehicle(item.id);
                  else router.push({ pathname:item.kind==="route"?"/route/[id]":"/stop/[id]", params:{id:item.id} });
                }}/>
              ))}
              {searchSettled && !search.isFetching && !search.error && !liveResults.length && !search.data?.length &&
                <Notice text="No matching routes, stops or live buses in view." />}
            </ScrollView>
          </Page></SearchBoundary>
        ) : null}
      </Modal>
      {!!selected && <ScrollView
            style={{
              flexGrow: 0,
              maxHeight: height * 0.36,
              backgroundColor: c.surface,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
            }}
            contentContainerStyle={{ padding: 14, gap: 8 }}
          >
            <Row><View style={{flex:1}}><Txt bold>Bus details</Txt></View><Button title="Close vehicle" secondary onPress={closeVehicle} /></Row>
            {detail.isFetching && <Loading />}
            {detail.error && <Notice error text="This bus’s details are temporarily unavailable." />}
            {publicMode && !displayVehicle && <Notice text="This bus observation is no longer available." />}
            {displayVehicle && (
              <>
                <Txt bold>{publicMode ? liveBusLabel(displayVehicle) : String(displayVehicle.registration || displayVehicle.id)}</Txt>
                {matchedRoute ? <Txt>{matchedRoute.route_long_name}</Txt> : routeId ? (
                  <Notice text={"Reported route ID: "+routeId+(publicMode?" · Not found in the published timetable.":"")} />
                ) : <Notice text="Route not reported for this bus." />}
                {publicMode && (
                  <>
                    {nextStop ? (
                      <>
                        <Txt bold>Next stop: {nextStop.stop.stop_name}</Txt>
                        <Txt>{nextStop.arrival===null ? "Estimated arrival: unavailable" :
                          "Estimated arrival: "+(nextStop.arrival-now<60?"under 1 min":Math.ceil((nextStop.arrival-now)/60)+" min")+" · "+clock(nextStop.arrival)+" IST"}</Txt>
                        <Txt small muted>GPS estimate, not a provider prediction. Based on the reported GPS and published route. Traffic and stop time can change the estimate.</Txt>
                      </>
                    ) : <Notice text="Next stop and ETA unavailable for this GPS report." />}
                    {liveRouteGeometry?.features.length ? (
                      <Button title="Show route on map" secondary onPress={()=>{const path={...liveRouteGeometry};lastBusRoute.current=path;setGeometry(path);closeVehicle();}} />
                    ) : null}
                  </>
                )}
                {routeId && (matchedRoute || !publicMode) ? (
                  <Button title="View route and stops" onPress={()=>{
                    closeVehicle();
                    router.push({pathname:"/route/[id]",params:{id:routeId}});
                  }} />
                ) : null}
                <Txt>GPS: {observationAge(displayVehicle.timestamp, now).freshness} · {observationAge(displayVehicle.timestamp, now).age ?? "Unknown"} seconds old</Txt>
                <Txt>Observed: {displayVehicle.timestamp ? clock(displayVehicle.timestamp,true) + " IST" : "Unavailable"}</Txt>
                <Txt>Speed: {typeof displayVehicle.speed === "number" && Number.isFinite(displayVehicle.speed)
                  ? Math.round(displayVehicle.speed * 3.6) + " km/h" : "Unavailable"} · Direction: {typeof displayVehicle.bearing === "number" && Number.isFinite(displayVehicle.bearing)
                  ? Math.round(displayVehicle.bearing) + "°" : "Unavailable"}</Txt>
                {matchedRoute && <Txt small muted>The route is reported by the feed. Stops and route map are from the published timetable.</Txt>}
              </>
            )}
          </ScrollView>}
      {selectedStop && (
        <ScrollView
          accessibilityLabel="Map stop details"
          style={{flexGrow:0,maxHeight:height*0.31,backgroundColor:c.surface,borderTopLeftRadius:20,borderTopRightRadius:20}}
          contentContainerStyle={{padding:14,gap:7}}
        >
          <Row>
            <View style={{flex:1,minWidth:115}}><Txt small muted>Bus stop</Txt><Txt bold>{selectedStop.stop_name}</Txt></View>
            <Button title="Close stop" secondary onPress={()=>setSelectedStop(null)} />
          </Row>
          {stopDepartures.isFetching ? <Txt small muted>Checking the timetable…</Txt> : upcoming.length ? (
            <>
              <Txt small bold>Upcoming scheduled departures</Txt>
              {upcoming.map(d=><Txt key={JSON.stringify([d.route,d.time])}>{d.route} · {clock(d.time)} IST</Txt>)}
              <Txt small muted>Timetable only, not a live prediction.</Txt>
            </>
          ) : <Txt small muted>{stopDepartures.error ? "Timetable temporarily unavailable." : "No upcoming departures available here."}</Txt>}
          <Button title="View stop timetable" secondary onPress={()=>{
            const id=selectedStop.stop_id; setSelectedStop(null);
            router.push({pathname:"/stop/[id]",params:{id}});
          }}/>
        </ScrollView>
      )}
    </View>
  );
}
