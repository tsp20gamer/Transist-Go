import {ARCHIVE_SOURCE} from "../archive/client";
import { useState } from "react";
import { Alert, Linking, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRuntime, queryClient } from "../hooks/runtime";
import { useActiveScreen } from "../hooks/query";
import { clearCache } from "../storage/store";
import { publicConnection, publicPositions } from "../services/publicLive";
import { Page, Card, Button, Txt, Notice, Row, Field } from "../components/ui";
export default function SettingsScreen(): React.JSX.Element {
  const {
    prefs,demo,archive,setDemo,resetLocal,
    update,
    setApi,
    connectionError,
    configured, sourceKey, scheduleStatus, refreshSchedule,
    api,
    caps,
    colors,
    token,
    setToken,
    publicLive,hasPublicLiveOverride,setPublicLive,
  } = useRuntime();
  const active = useActiveScreen();
  const [address, setAddress] = useState(prefs.api),
    [message, setMessage] = useState(""),
    [scheduleAdvanced,setScheduleAdvanced]=useState(false),
    [advanced, setAdvanced] = useState(false),
    [entry, setEntry] = useState("");
  const [project,setProject]=useState(""),[checking,setChecking]=useState(false);
  const connectPublic=async()=>{
    setChecking(true);
    try {
      const connection=publicConnection(project);
      const result=await publicPositions(connection,"78.2,17.1,78.7,17.7");
      setPublicLive(connection);
      setMessage(result.enabled?"Connected. Open Map to see current buses.":"Connected. The live feed is switched off.");
    } catch(e) {setMessage((e as Error).message);}
    finally {setChecking(false);}
  };
  const status = useQuery({
    queryKey: ["sources", sourceKey],
    queryFn: ({ signal }) => api.sources(signal),
    enabled: active,
  });
  async function clear() {
    try {
      await resetLocal();
      queryClient.clear();
      setToken(null);
      setAddress("");
      setEntry("");
      setProject("");
      setMessage("Saved data and local schedule cache cleared.");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <Page
      title="Make it yours."
      subtitle="TransitGo 0.9.4 · independent bus information."
    >
      <Card><Txt bold>Offline schedule demonstration</Txt><Txt small muted>Small archived 26 November 2026 GTFS excerpt. No live GPS, predictions, current service or backend. Demo saves are separate from normal saves.</Txt><Button title={demo?'Leave offline demo':'Open offline demo'} secondary onPress={()=>void setDemo(!demo).catch(e=>setMessage(e.message))}/></Card>
      <Card>
        <Txt bold>Appearance</Txt>
        <Row>
          {(["system", "light", "dark"] as const).map((theme) => (
            <Button
              key={theme}
              title={theme}
              secondary={prefs.theme !== theme}
              onPress={() =>
                void update({ theme }).catch((e) => setMessage(e.message))
              }
            />
          ))}
        </Row>
      </Card>
      <Card>
        <Txt bold>Saved data</Txt>
        <Txt small muted>
          50 favourites, 6 dated journeys, 8 recent searches. Static query
          references: 20 entries, 24-hour expiry. Journeys are retained up to 30
          days.
        </Txt>
        <Button
          title="Clear schedule cache"
          secondary
          onPress={() => {
            void clearCache()
              .then(() => {
                queryClient.clear();
                setMessage("Static schedule cache cleared.");
              })
              .catch((e) => setMessage(e.message));
          }}
        />
        <Button
          title="Clear all local data"
          secondary
          onPress={() =>
            Alert.alert(
              "Clear local data?",
              "Remove saved routes, stops, journeys, recent searches and preferences from this device.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Clear",
                  style: "destructive",
                  onPress: () => void clear(),
                },
              ],
            )
          }
        />
      </Card>
      <Card>
        <Txt bold>Route and timetable data</Txt>
        <Txt>
          {demo ? "Local demo · no backend requests" : scheduleStatus==="connected" ? "Supabase timetable connected · no login needed" : scheduleStatus==="checking" ? "Checking Supabase · offline route data available" : scheduleStatus==="unavailable" ? "Supabase unavailable · using offline routes" : scheduleStatus==="offline" ? "No internet · using offline routes" : archive ? "Offline route and stop data included · no URL needed" : configured ? "Custom timetable server configured" : "No timetable server"} ·{" "}
          {caps?.mode === "private" ? "Private evaluation" : "Schedule-only"}
        </Txt>
        {archive && <Txt small muted>Route search and stop lists work without a server. This reference does not include current departures.</Txt>}
        <Button title={scheduleAdvanced?"Hide optional timetable server":"Optional timetable server"} secondary onPress={()=>setScheduleAdvanced(!scheduleAdvanced)} />
        {scheduleAdvanced&&<>
        <Field
          label="Optional timetable server URL"
          value={address}
          onChangeText={setAddress}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="https://your-backend/api/v1"
        />
        <Button
          title={address.trim()?"Save timetable server URL":"Use app default"}
          onPress={() =>
            void setApi(address)
              .then(() =>
                setMessage(address.trim()?"Timetable server updated.":"Restored the app’s default timetable source."),
              )
              .catch((e) => setMessage(e.message))
          }
        />
        {connectionError && <Notice text={connectionError} />}
        <Button
          title="Check API status"
          secondary
          onPress={() => {refreshSchedule();void status.refetch();}}
        />
        {status.error && (
          <Notice error text={(status.error as Error).message} />
        )}
        {status.data && !archive && (
          <Txt small muted>
            Static bus source available. Live feed{" "}
            {status.data.feed.healthy ? "healthy" : "disabled or unavailable"}.
          </Txt>
        )}
        </>}
      </Card>
      <Card>
        <Txt bold>Live bus map</Txt>
        <Txt small muted>No account or invite key needed.</Txt>
        {demo ? <Notice text="Leave Offline Demo to connect the live map." /> : publicLive ?
          hasPublicLiveOverride ? <Button title="Clear test connection" secondary onPress={()=>{setPublicLive(null);setMessage("Test connection cleared.");}} /> : <Notice text="Configured in this build. Open Map to view the feed." /> : <>
            <Field label="Supabase project URL" value={project} onChangeText={setProject} autoCapitalize="none" keyboardType="url" />
            <Button title={checking?"Connecting…":"Connect live map"} disabled={checking||!project} onPress={()=>void connectPublic()} />
          </>}
      </Card>
      <Card>
        <Txt bold>Data & privacy</Txt>
        <Txt small muted>
          Contains data provided by TGSRTC · reclaim.city. Timetables may
          contain estimated times and do not guarantee actual operation. Live
          reuse permission is unresolved; public operation remains
          schedule-only.
        </Txt>
        <Txt small muted>
          Location is requested only when you tap a location action. Offline nearby search stays on your device. Online requests use rounded coordinates. No passenger location history,
          advertisements, analytics, background location or account
          registration.
        </Txt>
        <Txt small muted>
          Demo static data: ODbL 1.0 · opendatacommons.org/licenses/odbl/1-0/. The source excerpt is included in the downloadable project at mobile/src/demo/schedule.json. Street map by OpenFreeMap, © OpenMapTiles and OpenStreetMap contributors. Only tiles for the visible map area are requested; switch to Stops-only under Map → Layers to avoid those requests. No offline tile downloads.
        </Txt>
        <Button title="Download static data source (ODbL)" secondary onPress={()=>void Linking.openURL(ARCHIVE_SOURCE).catch(()=>setMessage(ARCHIVE_SOURCE))} />
        <Notice text="TransitGo is independent and is not an official TGSRTC service." />
      </Card>
      {message && <Notice text={message} />}
      <Button
        title={
          advanced ? "Hide advanced settings" : "Advanced connection settings"
        }
        secondary
        onPress={() => setAdvanced(!advanced)}
      />
      {advanced && (
        <Card>
          <Notice text="Private evaluation only. Credentials remain in memory and are cleared on disconnect or process restart. Never embed them in an APK." />
          <Field
            label="Private pilot session token"
            secureTextEntry
            value={entry}
            onChangeText={setEntry}
            autoCapitalize="none"
          />
          <Button
            title="Connect private session"
            disabled={caps?.mode !== "private" || entry.length < 24}
            onPress={() => {
              setToken(entry);
              setEntry("");
              setMessage("Private session connected in memory.");
            }}
          />
          <Button
            title="Disconnect private session"
            secondary
            onPress={() => {
              setToken(null);
              setEntry("");
              setMessage("Private session cleared.");
            }}
          />
        </Card>
      )}
    </Page>
  );
}
