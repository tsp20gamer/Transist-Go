import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { AppState, useColorScheme } from "react-native";
import NetInfo, {type NetInfoState} from "@react-native-community/netinfo";
import { capabilities, configuration } from "../services/validation";
import BuildConfig from "../config/build.json";
import {ArchiveClient} from '../archive/client';
import {DemoClient} from '../demo/client';
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
  onlineManager,
  useQuery,
} from "@tanstack/react-query";
import type { Capabilities, AppConfig } from "../../../shared/contracts";
import { CloudScheduleClient, TransitGoClient } from "../services/api";
import {publicConnection,type PublicLive} from "../services/publicLive";
import {
  EMPTY,
  readPreferences,
  writePreferences,
  clearCache,clearLocal,
  type Preferences,
} from "../storage/store";
import { apiUrl, retry } from "../logic/policy";
import { palette } from "../theme/tokens";
// Android/iOS native connectivity only; no third-party HTTP reachability probes.
NetInfo.configure({useNativeReachability:true,reachabilityShouldRun:()=>false});
const client = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: "offlineFirst",
      retry,
      retryDelay: (n, e) =>
        Math.max(
          1000 * Math.min(2 ** n, 30),
          Number((e as { retryAfterSeconds?: number }).retryAfterSeconds || 0) *
            1000,
        ),
      staleTime: 60000,
      gcTime: 300000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});
const Context = createContext<{
  prefs: Preferences;demo:boolean;archive:boolean;setDemo:(enabled:boolean)=>Promise<void>;resetLocal:()=>Promise<void>;
  update: (change: Partial<Preferences>) => Promise<void>;
  ready: boolean;
  active: boolean;
  api: TransitGoClient;
  configured: boolean;
  sourceKey: string;
  scheduleStatus: "demo"|"offline"|"checking"|"connected"|"unavailable"|"disabled"|"override";
  cloudScheduleConnected:boolean;
  refreshSchedule:()=>void;
  connectionError: string;
  setApi: (url: string) => Promise<void>;
  publicLive: PublicLive | null;
  hasPublicLiveOverride: boolean;
  setPublicLive: (v: PublicLive | null) => void;
  token: string | null;
  setToken: (v: string | null) => void;
  colors: ReturnType<typeof palette>;
  caps: Capabilities | undefined;
  config: AppConfig | undefined;
  online: boolean;
  setOnline: (v: boolean) => void;
} | null>(null);
const configuredSchedule=(BuildConfig as typeof BuildConfig&{scheduleCloudUrl?:string}).scheduleCloudUrl||"";
const configuredPublicLive = BuildConfig.publicLiveUrl ? publicConnection(BuildConfig.publicLiveUrl) : null;
function Runtime({ children }: { children: React.ReactNode }) {
  const [normalPrefs, setPrefs] = useState(EMPTY),
    [demoPrefs,setDemoPrefs]=useState(EMPTY),
    [ready, setReady] = useState(false),
    [active, setActive] = useState(
      AppState.currentState !== "background" &&
        AppState.currentState !== "inactive",
    ),
    [liveOverride,setRawPublicLive]=useState<PublicLive | null>(null),
    [token, setRawToken] = useState<string | null>(null),
    [online, setOnline] = useState(true),
    [networkKnown,setNetworkKnown] = useState(false),
    [cloudUnavailable, setCloudUnavailable] = useState(false);
  const system = useColorScheme();
  const demo=normalPrefs.demoMode??(BuildConfig.demoDefault===true);
  const publicLive=demo?null:(liveOverride??configuredPublicLive);
  const prefs=demo?{...normalPrefs,...demoPrefs,theme:normalPrefs.theme,api:normalPrefs.api}:normalPrefs;
  const latestPrefs=useRef(normalPrefs),latestDemo=useRef(demoPrefs);
  useEffect(() => {
    if (!active) return;
    const apply = (s: NetInfoState) => {
      const connected =
        s.isConnected !== false && s.isInternetReachable !== false;
      setOnline(connected);
      setNetworkKnown(true);
      onlineManager.setOnline(connected);
    };
    NetInfo.fetch()
      .then(apply)
      .catch(() => {});
    const unsubscribe = NetInfo.addEventListener(apply);
    return unsubscribe;
  }, [active]);
  useEffect(() => {
    Promise.all([readPreferences(),readPreferences('demo')])
      .then(([p,d]) => {latestPrefs.current=p;latestDemo.current=d;setPrefs(p);setDemoPrefs(d);})
      .finally(() => setReady(true));
    const subscription = AppState.addEventListener("change", (state) => {
      const isActive = state === "active";
      setActive(isActive);
      focusManager.setFocused(isActive);
      if (!isActive) {
        client.cancelQueries({ predicate: () => true });
        client.removeQueries({ queryKey: ["live"] });
        client.removeQueries({ queryKey: ["nearby"] });
      }
    });
    return () => subscription.remove();
  }, []);
  const configuredUrl =
    prefs.api || String(BuildConfig.apiBaseUrl || "") || configuredSchedule;
  let base = "",
    connectionError = "";
  try {
    base = !configuredUrl.trim() ? "" : apiUrl(
      configuredUrl,
      __DEV__ && BuildConfig.localDevelopment === true,
    );
  } catch (e) {
    connectionError = (e as Error).message;
  }
  const cloud=!!base&&base===configuredSchedule;
  const markCloudUnavailable=useCallback(()=>setCloudUnavailable(true),[]);
  const cloudApi=useMemo(()=>cloud?new CloudScheduleClient(base,markCloudUnavailable):null,[base,cloud,markCloudUnavailable]);
  const cloudHealth = useQuery({
    queryKey: ["cloud-schedule-health",base],
    queryFn: async ({signal})=>{
      const result=capabilities(await cloudApi!.capabilities(signal));
      if(result.mode!=="schedule"||result.live_positions)throw Error("Unexpected timetable service configuration.");
      if(!signal.aborted)setCloudUnavailable(false);
      return result;
    },
    enabled:ready&&active&&networkKnown&&online&&!demo&&cloud,
    networkMode:"online",retry:false,
    staleTime:60000,
    refetchInterval:online&&active&&cloud?(cloudUnavailable?45000:300000):false,
    refetchIntervalInBackground:false,
  });
  const cloudScheduleConnected=cloud&&!demo&&online&&cloudHealth.isSuccess&&!cloudUnavailable;
  const archive=!demo&&(!base||(cloud&&!cloudScheduleConnected));
  const sourceKey=demo?"demo":archive?"archive":`remote:${base}${token&&!cloud?":private":""}`;
  const api=useMemo(()=>demo?new DemoClient():archive?new ArchiveClient():cloudApi??new TransitGoClient(base,token),[base,token,demo,archive,cloudApi]);
  const capsQuery = useQuery({
    queryKey: ["capabilities",sourceKey],
    queryFn: async ({ signal }) => capabilities(await api.capabilities(signal)),
    enabled:ready&&active&&!cloudScheduleConnected,
    networkMode:demo||archive?"always":"offlineFirst",
    staleTime: 300000,
  });
  const configQuery = useQuery({
    queryKey: ["config",sourceKey],
    queryFn: async ({ signal }) =>
      configuration(await api.configuration(signal)),
    enabled:ready&&active,
    networkMode:demo||archive?"always":"offlineFirst",
    staleTime: 300000,
  });
  // Cancel outstanding work on a retired source; its query keys are deliberately
  // distinct so late archive/remote results cannot repaint the new source.
  useEffect(()=>()=>{void client.cancelQueries({predicate:q=>q.queryKey.includes(sourceKey)});},[sourceKey]);
  const scheduleStatus: NonNullable<React.ContextType<typeof Context>>["scheduleStatus"]=demo?"demo":!base?"disabled":!cloud?"override":!online?"offline":
    cloudScheduleConnected?"connected":cloudUnavailable||cloudHealth.isError?"unavailable":"checking";
  const update=async(change:Partial<Preferences>)=>{
    const dataKeys=['favourites','journeys','recents','home','work'];
    const local=demo?Object.fromEntries(Object.entries(change).filter(([k])=>dataKeys.includes(k))):{};
    const common=demo?Object.fromEntries(Object.entries(change).filter(([k])=>!dataKeys.includes(k))):change;
    if(Object.keys(local).length){const next={...latestDemo.current,...local};await writePreferences(next,'demo');latestDemo.current=next;setDemoPrefs(next);}
    if(Object.keys(common).length){const next={...latestPrefs.current,...common};await writePreferences(next);latestPrefs.current=next;setPrefs(next);}
  };
  const setDemo=async(enabled:boolean)=>{await client.cancelQueries();setRawToken(null);setRawPublicLive(null);client.clear();await update({demoMode:enabled});};
  const resetLocal=async()=>{await client.cancelQueries();client.clear();await clearLocal();latestPrefs.current=EMPTY;latestDemo.current=EMPTY;setPrefs(EMPTY);setDemoPrefs(EMPTY);setRawToken(null);setRawPublicLive(null);};
  const setApi = async (url: string) => {
    const safe = !url.trim() ? "" : apiUrl(
      url,
      __DEV__ && BuildConfig.localDevelopment === true,
    );
    await client.cancelQueries();
    client.clear();
    await clearCache();
    setRawToken(null);
    await update({api:safe,demoMode:false});
  };
  const setToken = (v: string | null) => {
    if(demo&&v)throw Error('Private GPS cannot be enabled in demo.');
    if(cloud&&v)throw Error("Private GPS is not supported by the public timetable service.");
    client.cancelQueries();
    client.clear();
    setRawToken(v);
  };
  const setPublicLive = (v:PublicLive | null) => {
    if(demo&&v)throw Error("Leave offline demo before connecting live tracking.");
    void client.cancelQueries({queryKey:["live"]});
    client.removeQueries({queryKey:["live"]});
    setRawPublicLive(v);
  };
  const value = {
    publicLive,hasPublicLiveOverride:!!liveOverride,setPublicLive,
    prefs,demo,archive,setDemo,resetLocal,
    update,
    ready,
    active,
    api,
    configured: true,
    sourceKey,scheduleStatus,cloudScheduleConnected,
    refreshSchedule:()=>{if(cloud&&networkKnown&&online)void cloudHealth.refetch();},
    connectionError:
      demo?'':connectionError ||
      (!cloud?String((capsQuery.error as Error | null)?.message || ""):""),
    setApi,
    token,
    setToken,
    colors: palette(
      prefs.theme === "system" ? system === "dark" : prefs.theme === "dark",
    ),
    caps: cloudScheduleConnected?cloudHealth.data:capsQuery.data,
    config: configQuery.data,
    online,
    setOnline,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function RuntimeProvider({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <Runtime>{children}</Runtime>
    </QueryClientProvider>
  );
}
export function useRuntime() {
  const value = useContext(Context);
  if (!value) throw Error("Runtime provider missing.");
  return value;
}
export { client as queryClient };
