import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StopRecord } from "../../../shared/contracts";
import { useRuntime } from "../hooks/runtime";
import { useActiveScreen, useDebounced } from "../hooks/query";
import { staticRequest } from "../services/api";
import { records, stop } from "../services/validation";
import { Field, Button, Notice, Loading } from "./ui";
export function StopSearch({
  label,
  value,
  onSelect,
  onClear,
}: {
  label: string;
  value?: StopRecord;
  onSelect: (s: StopRecord) => void;
  onClear?: () => void;
}) {
  const { api, demo, archive, sourceKey } = useRuntime();
  const [q, setQ] = useState(""),
    [editing, setEditing] = useState(false);
  const text = useDebounced(q);
  const active = useActiveScreen();
  const result = useQuery({
    queryKey: ["stops", text, sourceKey],
    queryFn: async ({ signal }) => {
      const r = await staticRequest(
        "stops:" + text,
        () => api.stops(text, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return { ...r, stops: records(r.stops, 30).map(stop) };
    },
    enabled: active && editing && text.trim().length >= 2,
  });
  return (
    <>
      {editing && result.isFetching && <Loading />}
      <Field
        label={label}
        value={editing ? q : value?.stop_name || q}
        placeholder="Stop or locality · choose exact direction"
        onFocus={() => {
          setQ(value?.stop_name || q);
          setEditing(true);
        }}
        onChangeText={(text) => {
          setQ(text);
          onClear?.();
        }}
      />
      {editing &&
        result.data?.stops.slice(0, 6).map((s) => (
          <Button
            key={s.stop_id}
            title={s.stop_name}
            secondary
            onPress={() => {
              onSelect(s);
              setQ(s.stop_name);
              setEditing(false);
            }}
          />
        ))}
      {editing &&
        text.length >= 2 &&
        result.data &&
        !result.data.stops.length && (
          <Notice text="No supported stop found. Try another spelling or locality." />
        )}
      {result.error && <Notice text={(result.error as Error).message} error />}
      {!archive && result.data?.offline_reference && (
        <Notice text="Saved stop search · offline reference." />
      )}
    </>
  );
}
