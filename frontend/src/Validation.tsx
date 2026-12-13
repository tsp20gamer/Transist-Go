import { TransitGoClient } from "../../shared/client";
import type {Prediction} from "./contracts/api-v1.generated";
import {eligiblePrediction} from "./predictions";
import { useEffect, useState } from "react";
import { Download, ClipboardCheck, Check, X } from "lucide-react";
import { api, type Stop, type Vehicle } from "./data";
import { csv, predictionError, type Observation } from "./observations";
function read(): Observation[] {
  try {
    const data = JSON.parse(
      localStorage.getItem("transitgo.observations") || "[]",
    );
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
export default function Validation({
  bus,
  onClose,
}: {
  bus: Vehicle | null;
  onClose: () => void;
}) {
  const [records, setRecords] = useState<Observation[]>(read),
    [stops, setStops] = useState<Stop[]>([]),
    [saved, setSaved] = useState(false),
    [error, setError] = useState("");
  const [stopQuery,setStopQuery]=useState("");
  const [predictionSource,setPredictionSource]=useState("provider");
  const [historyAllowed,setHistoryAllowed]=useState(false);
  const [registration, setRegistration] = useState(bus?.registration || ""),
    [stopId, setStopId] = useState("");
  const [captured, setCaptured] = useState<{
    id: string;
    trip_id: string;
    time: number;
    vehicle: string;
    stop: string;
    at: number;
    lat: number | null;
    lon: number | null;
    vehicle_id: string;
    service_date: string | null;
    stop_sequence: string | null;
    source: string;
    generated: number;
    observed: number | null;
  } | null>(null);
  useEffect(()=>{
    if(bus?.journey?.stops)setStops([...new Map(bus.journey.stops.map(s=>[s.stop_id,s])).values()]);
    new TransitGoClient('/api/v1',sessionStorage.getItem('transitgo.pilot')).capabilities().then(c=>setHistoryAllowed(c.persistent_history_enabled)).catch(()=>setHistoryAllowed(false));
  },[bus]);
  useEffect(()=>{
    if(stopQuery.trim().length<2)return;
    const c=new AbortController();const t=setTimeout(()=>new TransitGoClient('/api/v1',sessionStorage.getItem('transitgo.pilot')).stops(stopQuery,c.signal).then(x=>setStops(x.stops.map(s=>({...s,stop_sequence:''})))).catch(e=>{if(!c.signal.aborted)setError(e.message);}),250);
    return ()=>{clearTimeout(t);c.abort();};
  },[stopQuery]);
  async function capture() {
    if (!bus || !stopId) {
      setError(
        "Select a tracked vehicle and the exact stop to capture its prediction.",
      );
      return;
    }
    try {
      if(predictionSource==='transitgo'){
        const detail=await new TransitGoClient('/api/v1',sessionStorage.getItem('transitgo.pilot')).vehicle(bus.id);
        const estimates=(detail.analysis?.predictions||[]) as Prediction[];
        const prediction=estimates.find(p=>p.stop_id===stopId&&eligiblePrediction(p,Date.now()/1000));
        if(!prediction){setError('No eligible TransitGo experimental estimate is available for this exact vehicle and stop.');return;}
        setCaptured({vehicle_id:detail.vehicle.id,id:prediction.prediction_id||crypto.randomUUID(),trip_id:prediction.trip_id||'',time:prediction.predicted_arrival!,vehicle:String(detail.vehicle.registration||''),stop:stopId,at:Date.now()/1000,lat:historyAllowed?detail.vehicle.lat:null,lon:historyAllowed?detail.vehicle.lon:null,observed:prediction.source_gps_timestamp??null,service_date:prediction.service_date??null,stop_sequence:String(prediction.stop_sequence??''),source:'transitgo_experimental',generated:prediction.generated_at});setError('');return;
      }
      const v = await api<Vehicle>("vehicles/" + encodeURIComponent(bus.id));
      const stop = v.journey?.stops.find(
        (s) => s.stop_id === stopId && s.predicted_at,
      );
      if (!stop?.predicted_at) {
        setError(
          "No eligible prediction is available for this vehicle and stop.",
        );
        return;
      }
      setCaptured({
        id: `provider:${v.id}:${v.trip_id}:${stop.stop_sequence}:${v.timestamp}:${stop.predicted_at}`,
        source: "provider_predicted",
        vehicle_id:v.id,
        generated: Date.now()/1000,
        service_date: (v as Vehicle & {service_date?:string}).service_date??null,
        stop_sequence: stop.stop_sequence,
        trip_id: v.trip_id || "",
        time: stop.predicted_at,
        vehicle: v.registration || "",
        stop: stopId,
        at: Date.now() / 1000,
        lat: v.lat,
        lon: v.lon,
        observed: v.timestamp,
      });
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const arrival = String(form.get("arrival") || ""),
      departure = String(form.get("departure") || "");
    // datetime-local values use the observer's explicitly stated IST timezone.
    const arrivalISO = arrival ? arrival + "+05:30" : "",
      departureISO = departure ? departure + "+05:30" : "";
    if (!arrivalISO && !departureISO) {
      setError("Record an actual arrival or departure time.");
      return;
    }
    if (
      departureISO &&
      arrivalISO &&
      Date.parse(departureISO) < Date.parse(arrivalISO)
    ) {
      setError("Departure must follow arrival.");
      return;
    }
    if (
      (arrivalISO && Date.parse(arrivalISO) > Date.now() + 60000) ||
      (departureISO && Date.parse(departureISO) > Date.now() + 60000)
    ) {
      setError("Actual observations must be in the past.");
      return;
    }
    const o: Observation = {
      id: crypto.randomUUID(),
      captured_trip_id: captured?.trip_id ?? null,
      confirmed_stop_call: form.get("confirmed") === "on",
      registration: registration.trim(),
      route: String(form.get("route") || ""),
      stop_id: stopId,
      stop_name: stops.find((s) => s.stop_id === stopId)?.stop_name || "",
      arrival: arrivalISO,
      departure: departureISO,
      gps_lat: historyAllowed ? captured?.lat ?? bus?.lat ?? null : null,
      gps_lon: historyAllowed ? captured?.lon ?? bus?.lon ?? null : null,
      gps_observed_at: captured?.observed ?? bus?.timestamp ?? null,
      predicted_at: captured?.time ?? null,
      prediction_id: captured?.id ?? null,
      prediction_vehicle: captured?.vehicle ?? null,
      prediction_stop: captured?.stop ?? null,
      prediction_captured_at: captured?.at ?? null,
      error_seconds: null,
      recorded_at: new Date().toISOString(),
      prediction_source:captured?.source||'unavailable',
      captured_vehicle_id:captured?.vehicle_id??null,
      captured_service_date:captured?.service_date??null,
      captured_stop_sequence:captured?.stop_sequence??null,
      prediction_generated_at:captured?.generated??null,
      provenance:form.get('synthetic')==='on'?'synthetic':'independently_observed',
    };
    if (
      (arrivalISO && !Number.isFinite(Date.parse(arrivalISO))) ||
      (departureISO && !Number.isFinite(Date.parse(departureISO)))
    ) {
      setError("Enter a valid observation time.");
      return;
    }
    o.error_seconds = predictionError(o);
    try {
      const next = [o, ...records];
      localStorage.setItem("transitgo.observations", JSON.stringify(next));
      setRecords(next);
      setSaved(true);
      setError("");
    } catch {
      setError(
        "Device storage is full. Export existing observations before trying again.",
      );
    }
  }
  function exportCSV() {
    const url = URL.createObjectURL(
      new Blob([csv(records)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "transitgo-observations.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Give browsers time to consume the Blob before releasing it.
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <section className="validation panel">
      <div className="section-top">
        <div>
          <div className="eyebrow">PASSENGER VALIDATION</div>
          <h2>
            What happened
            <br />
            at your stop?
          </h2>
        </div>
        <button aria-label="Close observation form" onClick={onClose}>
          <X />
        </button>
      </div>
      <p className="muted">
        Record what you see. Observations stay on this device. All entered times
        are IST.
      </p>
      <form onSubmit={submit}>
        <label>
          Bus registration
          <input
            required
            value={registration}
            onChange={(e) => {
              setRegistration(e.target.value);
              setSaved(false);
            }}
            placeholder="Enter the actual bus registration"
          />
        </label>
        <label>
          Route shown on bus
          <input
            name="route"
            defaultValue={bus?.match?.route_short_name || ""}
            placeholder="Route or destination board"
          />
        </label>
        <label>Search a statewide bus stop<input aria-label="Search observed bus stop" value={stopQuery} onChange={e=>{setStopQuery(e.target.value);setStopId('');setCaptured(null);}} placeholder="Stop, locality or supported landmark"/></label>
        <label>
          Observed stop
          <select
            required
            aria-label="Observed stop"
            value={stopId}
            onChange={(e) => {
              setStopId(e.target.value);
              setCaptured(null);
            }}
          >
            <option value="">Choose an exact stop</option>
            {stops.map((s) => (
              <option key={s.stop_id} value={s.stop_id}>
                {s.stop_name}
              </option>
            ))}
          </select>
        </label>
        <div className="observation-times">
          <label>
            Actual arrival
            <input type="datetime-local" step="1" name="arrival" />
          </label>
          <label>
            Actual departure
            <input type="datetime-local" step="1" name="departure" />
          </label>
        </div>
        <label>Prediction to capture<select aria-label="Prediction source to validate" value={predictionSource} onChange={e=>{setPredictionSource(e.target.value);setCaptured(null);}}><option value="provider">Provider prediction</option><option value="transitgo">TransitGo experimental estimate</option></select></label>
        <p className="micro-copy">Raw GPS coordinates are not stored unless live-history permission is enabled. A captured estimate is not an observed arrival.</p>
        <label className="confirm-observation"><input type="checkbox" name="synthetic"/> This is a labelled synthetic test entry.</label>
        <button type="button" className="capture-button" onClick={capture}>
          <ClipboardCheck size={16} />
          {captured ? "Prediction captured" : "Capture available prediction"}
        </button>
        <p className="micro-copy">
          {captured
            ? "Captured before observation · " +
              new Date(captured.time * 1000).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
              })
            : "Optional. Open a tracked bus first to capture its GPS and eligible prediction. Manual entries without a reliable match do not produce an ETA error."}
        </p>
        {captured && (
          <label className="confirm-observation">
            <input type="checkbox" name="confirmed" />I observed this captured
            vehicle at this exact stop call.
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary">
          {saved ? <Check size={17} /> : <ClipboardCheck size={17} />}{" "}
          {saved ? "Observation saved" : "Save observation"}
        </button>
      </form>
      <div className="local-section-heading">
        <h3>{records.length} local observations</h3>
        <button onClick={exportCSV} disabled={!records.length}>
          <Download size={16} />
          CSV
        </button>
      </div>
      {records.map((o) => (
        <article className="observation-record" key={o.id}>
          <b>
            {o.registration} · {o.route || "Route unavailable"}
          </b>
          <small>{o.stop_name} · {o.prediction_source||"Prediction source unavailable"} · {o.provenance||"Unclassified legacy record"}</small>
          <small>{o.arrival || "Arrival unrecorded"}</small>
          <span>
            {o.error_seconds === null
              ? "Prediction error unavailable"
              : (o.error_seconds > 0 ? "+" : "") +
                o.error_seconds +
                " s prediction error"}
          </span>
          <button
            type="button"
            className="remove-observation"
            onClick={() => {
              const next = records.filter((r) => r.id !== o.id);
              localStorage.setItem(
                "transitgo.observations",
                JSON.stringify(next),
              );
              setRecords(next);
            }}
          >
            Remove observation
          </button>
        </article>
      ))}
    </section>
  );
}
