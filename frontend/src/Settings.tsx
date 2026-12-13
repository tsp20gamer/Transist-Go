import {lazy,Suspense} from "react";
const LoadingDiagnostics=lazy(()=>import("./LoadingDiagnostics"));
import {
  Moon,
  Sun,
  ArrowUpRight,
  ShieldCheck,
  ClipboardCheck,
  X,
} from "lucide-react";
export default function Settings({
  theme,
  onTheme,
  onClose,
  onValidate,
  onDiagnostics,
  onLocal,
  onIntelligence,
}: {
  theme: string;
  onTheme: () => void;
  onClose: () => void;
  onValidate: () => void;
  onDiagnostics: () => void;
  onLocal: () => void;
  onIntelligence: () => void;
}) {
  return (
    <section className="settings panel">
      <div className="section-top">
        <div>
          <div className="eyebrow">MAKE IT YOURS</div>
          <h2>
            A clearer way
            <br />
            to travel.
          </h2>
        </div>
        <button onClick={onClose} aria-label="Close settings">
          <X />
        </button>
      </div>
      <div className="settings-group">
        <h3>Your preferences</h3>
        <button className="setting-row" onClick={onLocal}>
          <ClipboardCheck size={20} />
          <span>
            TransitGo Local
            <small>Existing local corridor and validation pilot</small>
          </span>
          <ArrowUpRight size={18} />
        </button>
        <button className="setting-row" onClick={onTheme}>
          {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
          <span>
            Appearance
            <small>
              Switch to {theme === "light" ? "dark" : "light"} theme
            </small>
          </span>
          <ArrowUpRight size={18} />
        </button>
      </div>
      <details className="settings-group advanced-settings">
        <summary>Advanced · diagnostics & private evaluation</summary>
        <button className="setting-row" onClick={onIntelligence}>
          <ShieldCheck size={20} />
          <span>
            Transport intelligence
            <small>Prediction sources, route quality and validation</small>
          </span>
          <ArrowUpRight size={18} />
        </button>
        <button className="setting-row" onClick={onValidate}><ClipboardCheck size={20}/><span>Passenger validation<small>Local observations and CSV export</small></span><ArrowUpRight size={18}/></button>
        <button className="setting-row" onClick={onDiagnostics}><ShieldCheck size={20}/><span>Developer diagnostics<small>Feed health and private pilot access</small></span><ArrowUpRight size={18}/></button>
        <details><summary>Loading & memory measurements</summary><Suspense fallback={<p>Loading measurements…</p>}><LoadingDiagnostics/></Suspense></details>
      </details>
      <div className="settings-group">
        <h3>Data you can understand</h3>
        <p>
          Schedules come from the statewide TGSRTC GTFS packaged by
          reclaim.city. GPS and arrival predictions use Reclaim in the
          authorised private evaluation environment.
        </p>
        <p>
          Live points use their individual observation timestamps. A bus near a
          route is never assigned to it by proximity alone.
        </p>
        <a
          href="https://api.reclaim.city/docs/"
          target="_blank"
          rel="noreferrer"
        >
          Read the source documentation <ArrowUpRight size={15} />
        </a>
      </div>
      <div className="privacy-card">
        <ShieldCheck size={24} />
        <h3>Your location stays yours.</h3>
        <p>
          Location is requested only when you tap the location control. Nearby
          queries send rounded coordinates. No accounts or analytics trackers.
        </p>
      </div>
      <p className="micro-copy">
        TransitGo is independent and is not an official TGSRTC service. Contains
        data provided by TGSRTC · reclaim.city. Public live reuse permission
        remains unresolved.
      </p>
    </section>
  );
}
