import { useState } from "react";
import { useRouter } from "../navigation";
import { Page, Card, Button, Txt, Notice, Row } from "../components/ui";
import { useRuntime } from "../hooks/runtime";
import { clock, duration } from "../logic/policy";
export default function SavedScreen(): React.JSX.Element {
  const { prefs, update } = useRuntime();
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <Page
      title="Your usual ways."
      subtitle="Saved on this device. No account needed."
    >
      {error && <Notice text={error} error />}
      {!prefs.favourites.length && !prefs.journeys.length && (
        <Notice text="Favourite a route or stop, or save a static itinerary from Planner." />
      )}
      {prefs.favourites.map((f) => (
        <Card key={f.kind + f.id}>
          <Txt bold>{f.name}</Txt>
          <Row>
            <Button
              title={f.kind === "route" ? "Open route" : "Scheduled departures"}
              secondary
              onPress={() =>
                router.push({
                  pathname: f.kind === "route" ? "/route/[id]" : "/stop/[id]",
                  params: { id: f.id },
                })
              }
            />
            <Button
              title="Remove"
              secondary
              onPress={() =>
                void update({
                  favourites: prefs.favourites.filter(
                    (x) => x.id !== f.id || x.kind !== f.kind,
                  ),
                }).catch((e) => setError(e.message))
              }
            />
          </Row>
        </Card>
      ))}
      <Txt bold>Saved static journeys</Txt>
      {prefs.journeys.map(({ value: j, savedAt }) => (
        <Card key={j.id}>
          <Txt bold>
            {j.legs.map((l) => l.route).join(" → ")} ·{" "}
            {duration(j.duration_seconds)}
          </Txt>
          <Txt>
            {clock(j.departure)} → {clock(j.arrival)} IST · {j.transfers}{" "}
            transfers
          </Txt>
          <Txt small muted>
            {new Date(j.departure).toLocaleDateString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            · saved {new Date(savedAt).toLocaleDateString("en-IN")}. This is a
            dated reference, not a current arrival.
          </Txt>
          {j.legs.map((l, i) => (
            <Txt small key={l.trip_id + i}>
              {l.route}: {l.from.stop_name} → {l.to.stop_name},{" "}
              {clock(l.departure)}–{clock(l.arrival)} IST
            </Txt>
          ))}
          <Button
            title="Remove journey"
            secondary
            onPress={() =>
              void update({
                journeys: prefs.journeys.filter((x) => x.value.id !== j.id),
              }).catch((e) => setError(e.message))
            }
          />
        </Card>
      ))}
    </Page>
  );
}
