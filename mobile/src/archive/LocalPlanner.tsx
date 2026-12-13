import { useMemo,useState } from "react";
import type {StopRecord} from "../../../shared/contracts";
import {useQuery} from "@tanstack/react-query";
import {useActiveScreen} from "../hooks/query";
import {useRuntime} from "../hooks/runtime";
import {records,route} from "../services/validation";
import {useRouter} from "../navigation";
import {StopSearch} from "../components/StopSearch";
import {Page,Notice,Txt,Card,Button,Loading} from "../components/ui";
import {directRoutes} from "./client";

export default function LocalPlanner(){
 const [from,setFrom]=useState<StopRecord>(),[to,setTo]=useState<StopRecord>();
 const {api,cloudScheduleConnected,sourceKey}=useRuntime();
 const active=useActiveScreen();
 const local=useMemo(()=>!cloudScheduleConnected&&from&&to?directRoutes(from.stop_id,to.stop_id):[],[from,to,cloudScheduleConnected]);
 const usable=!!from&&!!to&&from.stop_id!==to.stop_id;
 const direct=useQuery({
   queryKey:["direct-routes",from?.stop_id,to?.stop_id,sourceKey],
   queryFn:async({signal})=>{
     const params=new URLSearchParams({origin:from!.stop_id,destination:to!.stop_id});
     const response=await api.request<{routes:unknown}>("direct?"+params,signal);
     return records(response.routes,30).map(r=>{const count=Number(r.count);if(!Number.isInteger(count)||count<1)throw Error("Invalid stop count.");return {...route(r),count};});
   },
   enabled:active&&cloudScheduleConnected&&usable,
 });
 const routes=cloudScheduleConnected?direct.data||[]:local;
 const router=useRouter();
 return <Page title="Find a direct bus." subtitle={cloudScheduleConnected?"Supabase route reference":"Offline route reference"}>
   <Notice text={cloudScheduleConnected?"Find routes that serve both stops in order. This lookup does not give departure times or plan transfers.":"Check which published routes serve both stops in order. Timed journeys, transfers and current departures aren’t available offline."}/>
   <StopSearch label="From stop" value={from} onSelect={setFrom} onClear={()=>setFrom(undefined)}/>
   <StopSearch label="To stop" value={to} onSelect={setTo} onClear={()=>setTo(undefined)}/>
   {direct.isFetching&&<Loading/>}
   {direct.error&&<Notice error text={(direct.error as Error).message}/>}
   {!direct.isFetching&&!direct.error&&from&&to&&(from.stop_id===to.stop_id?<Notice text="Choose two different stops."/>:!routes.length?<Notice text="No direct route found in the included stop patterns. This does not rule out a current service or a transfer."/>:routes.map(r=><Card key={r.route_id}><Txt bold>{r.route_short_name}</Txt><Txt muted>{r.route_long_name} · {r.count} stop intervals</Txt><Button title="View route stops" secondary onPress={()=>router.push({pathname:'/route/[id]',params:{id:r.route_id}})}/></Card>))}
 </Page>;
}
