import {LocationSettings} from "../components/LocationSettings";
import {DEMO} from '../demo/client';
import { useState, useEffect, useRef } from "react";
import { useRouter } from "../navigation";
import { useQuery } from "@tanstack/react-query";
import { Page, Card, Button, Txt, Notice, Loading } from "../components/ui";
import { StopSearch } from "../components/StopSearch";
import { useRuntime } from "../hooks/runtime";
import { useActiveScreen } from "../hooks/query";
import { oneShotLocation } from "../services/location";
import { records, stop } from "../services/validation";
export default function NearbyScreen(): React.JSX.Element {
  const { api,demo,archive,sourceKey } = useRuntime();
  const activeRef = useRef(true);
  const active = useActiveScreen();
  const router = useRouter();
  const [point, setPoint] = useState<{
      lat: number;
      lon: number;
      accuracy: number | null;
    } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const data = useQuery({
    queryKey: ["nearby", point?.lat.toFixed(3), point?.lon.toFixed(3), sourceKey],
    queryFn: async ({ signal }) => {
      const r = await api.nearby(point!.lat, point!.lon, signal);
      return records(r.stops, 40).map(stop);
    },
    enabled: active && !!point,
    gcTime: 0,
  });
  useEffect(() => {
    activeRef.current = active;
    if (!active) setPoint(null);
    return () => {
      activeRef.current = false;
    };
  }, [active]);
  async function locate() {
    setBusy(true);
    setError("");
    try {
      const result = await oneShotLocation();
      if (activeRef.current) setPoint(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page
      title="Around your stop."
      subtitle="Request your location once, or search manually."
    >
      {demo&&<Card><Txt bold>Sample stops, not your nearby area</Txt><Txt small muted>No passenger location is requested in demo. Browse this bounded archived excerpt.</Txt>{DEMO.stops.map(s=><Button key={s.stop_id} title={s.stop_name} secondary onPress={()=>router.push({pathname:'/stop/[id]',params:{id:s.stop_id}})}/>)}</Card>}
      <Notice text={archive?"Only foreground permission is requested. Nearby lookup stays on this phone. No location history is saved.":"Only foreground permission is requested. Approximate location works. Nearby coordinates are rounded before being sent; no location history is saved."} />
      <Button
        title={busy ? "Getting location…" : "Find nearby stops"}
        disabled={busy||demo}
        onPress={() => void locate()}
      />
      {error && <Notice error text={error} />}
      <LocationSettings message={error} onError={setError} />
      <StopSearch
        label="Search without location"
        onSelect={(s) =>
          router.push({ pathname: "/stop/[id]", params: { id: s.stop_id } })
        }
      />
      {point && (
        <Txt small muted>
          Approximate accuracy:{" "}
          {point.accuracy ? Math.round(point.accuracy) + " m" : "unavailable"}.
          Check the correct side and direction.
        </Txt>
      )}
      {data.isFetching && <Loading />}
      {data.error && <Notice error text={(data.error as Error).message} />}
      {archive && data.data?.length===0 && <Notice text="No published stops found within 3 km in the offline reference. Try searching by stop name." />}
      {data.data?.map((s) => (
        <Card key={s.stop_id}>
          <Txt bold>{s.stop_name}</Txt>
          <Txt small muted>
            {Number.isFinite(s.distance_m)
              ? `${s.distance_m} m straight-line distance`
              : "Distance unavailable"}{" "}
            · not a verified walking path
          </Txt>
          <Button
            title={archive?"Stop details":"Scheduled departures"}
            secondary
            onPress={() =>
              router.push({ pathname: "/stop/[id]", params: { id: s.stop_id } })
            }
          />
        </Card>
      ))}
    </Page>
  );
}
