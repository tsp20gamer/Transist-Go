import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";
import { RuntimeProvider, queryClient, useRuntime } from "../src/hooks/runtime";
import { CloudScheduleClient, staticRequest } from "../src/services/api";
import { readCache } from "../src/storage/store";

const mockCloudBase="https://abcdefghijklmnopqrst.supabase.co/functions/v1/transitgo-schedule/api/v1";
let mockOnline=true;
let mockOnNetwork:(state:{isConnected:boolean;isInternetReachable:boolean})=>void=()=>{};
jest.mock("../src/config/build.json",()=>({demoDefault:false,apiBaseUrl:"",localDevelopment:false,benchmark:false,scheduleCloudUrl:"https://abcdefghijklmnopqrst.supabase.co/functions/v1/transitgo-schedule/api/v1"}));
jest.mock("@react-native-community/netinfo",()=>({__esModule:true,default:{
 configure:jest.fn(),
 fetch:async()=>({isConnected:mockOnline,isInternetReachable:mockOnline}),
 addEventListener:(fn:typeof mockOnNetwork)=>{mockOnNetwork=fn;return ()=>{};},
}}));
const wrapper=({children}:{children:React.ReactNode})=><RuntimeProvider>{children}</RuntimeProvider>;
const send=(body:object,status=200)=>({ok:status===200,status,json:async()=>body,headers:new Headers()} as Response);
const caps={api_version:"1",mode:"schedule",live_positions:false,schedule_routing:false};
const config={...caps, map:{raster_url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png"},polling:{minimum_seconds:30}};
beforeEach(async()=>{await AsyncStorage.clear();queryClient.clear();onlineManager.setOnline(true);mockOnline=true;});
afterEach(()=>{queryClient.clear();onlineManager.setOnline(true);jest.restoreAllMocks();});

test("selects no-key Supabase schedules after a compatible capability response",async()=>{
 const fetchMock=jest.spyOn(global,"fetch").mockImplementation(async url=>send(String(url).endsWith("/capabilities")?caps:config));
 const r=await renderHook(()=>useRuntime(),{wrapper});
 await waitFor(()=>expect(r.result.current.scheduleStatus).toBe("connected"));
 expect(r.result.current.archive).toBe(false);
 expect(r.result.current.api).toBeInstanceOf(CloudScheduleClient);
 expect(fetchMock).toHaveBeenCalledWith(mockCloudBase+"/capabilities",expect.objectContaining({headers:{}}));
 expect(()=>r.result.current.setToken("private-never-send")).toThrow("public timetable");
});

test("no network means archive is available with no failed server requirement",async()=>{
 mockOnline=false;
 const fetchMock=jest.spyOn(global,"fetch").mockRejectedValue(Error("offline"));
 const r=await renderHook(()=>useRuntime(),{wrapper});
 await waitFor(()=>expect(r.result.current.scheduleStatus).toBe("offline"));
 expect(r.result.current.archive).toBe(true);
 expect((await r.result.current.api.routes("277D")).routes.some(x=>x.route_short_name==="277D")).toBe(true);
 expect(fetchMock).not.toHaveBeenCalled();
});

test("known-offline and remote queries use distinct cache namespaces on reconnect",async()=>{
 mockOnline=false;
 const fetchMock=jest.spyOn(global,"fetch").mockImplementation(async url=>send(String(url).endsWith("/capabilities")?caps:config));
 const r=await renderHook(()=>useRuntime(),{wrapper});
 await waitFor(()=>expect(r.result.current.scheduleStatus).toBe("offline"));
 expect(r.result.current.sourceKey).toBe("archive");
 await act(async()=>mockOnNetwork({isConnected:true,isInternetReachable:true}));
 await waitFor(()=>expect(r.result.current.scheduleStatus).toBe("connected"));
 expect(r.result.current.sourceKey).toBe("remote:"+mockCloudBase);
 expect(fetchMock).toHaveBeenCalled();
});

test("an unavailable server falls back to archive, including mid-session request failure",async()=>{
 const fetchMock=jest.spyOn(global,"fetch").mockImplementation(async url=>String(url).includes("/routes?")?send({detail:"not ready"},503):send(String(url).endsWith("/capabilities")?caps:config));
 const r=await renderHook(()=>useRuntime(),{wrapper});
 await waitFor(()=>expect(r.result.current.scheduleStatus).toBe("connected"));
 await act(async()=>{await expect(r.result.current.api.routes("277D")).rejects.toThrow("not ready");});
 expect(r.result.current.scheduleStatus).toBe("unavailable");
 expect(r.result.current.archive).toBe(true);
 expect(fetchMock).toHaveBeenCalled();
});

test("static caches keep prior server and new server responses separate",async()=>{
 await staticRequest("routes:route",async()=>({label:"old"}),undefined,false,"old-source");
 await staticRequest("routes:route",async()=>({label:"new"}),undefined,false,"new-source");
 expect((await readCache("routes:route::old-source"))?.data).toEqual({label:"old"});
 expect((await readCache("routes:route::new-source"))?.data).toEqual({label:"new"});
 onlineManager.setOnline(false);
 expect(await staticRequest("routes:route",async()=>({label:"should not run"}),undefined,false,"new-source")).toMatchObject({label:"new",offline_reference:true});
});

test("configured Supabase hostname produces a public uncredentialed schedule service URL",()=>{
 const {configuration}=require("../scripts/configure.cjs");
 expect(configuration({TRANSITGO_PUBLIC_LIVE_URL:"https://abcdefghijklmnopqrst.supabase.co"}).scheduleCloudUrl).toBe(mockCloudBase);
 expect(()=>configuration({TRANSITGO_SCHEDULE_SUPABASE_URL:"https://key@abcdefghijklmnopqrst.supabase.co"})).toThrow();
});
