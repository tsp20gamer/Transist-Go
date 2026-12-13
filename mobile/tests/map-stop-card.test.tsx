import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {RuntimeProvider, queryClient} from "../src/hooks/runtime";
import {SelectionProvider} from "../src/map/selection";
import Map from "../src/screens/MapScreen";

const mockPush=jest.fn();
jest.mock("../src/config/build.json",()=>({demoDefault:false,apiBaseUrl:"",localDevelopment:false,publicLiveUrl:"https://abcdefghijklmnopqrst.supabase.co",scheduleCloudUrl:"https://abcdefghijklmnopqrst.supabase.co/functions/v1/transitgo-schedule/api/v1"}));
jest.mock("@react-native-community/netinfo",()=>({__esModule:true,default:{configure:jest.fn(),fetch:async()=>({isConnected:true,isInternetReachable:true}),addEventListener:()=>jest.fn()}}));
jest.mock("../src/navigation",()=>({useRouter:()=>({push:mockPush}),useIsFocused:()=>true}));
jest.mock("../src/map/NativeMapLazy",()=>({__esModule:true,default:({stops,onStop}: {stops:{stop_id:string}[]; onStop:(id:string)=>void})=>{
  const {createElement,Fragment}=require("react"), {Pressable}=require("react-native");
  return createElement(Fragment,null,...stops.map(s=>createElement(Pressable,{key:s.stop_id,onPress:()=>onStop(s.stop_id),accessibilityRole:"button",accessibilityLabel:"Map stop "+s.stop_id})));
}}));
afterEach(()=>{queryClient.clear();jest.restoreAllMocks();});

test("tap a map stop to preview its actual timetable without leaving the map",async()=>{
  await AsyncStorage.clear();
  const now = Math.floor(Date.now()/1000);
  const fetcher=jest.spyOn(global,"fetch").mockImplementation(async val=>{
    const url=new URL(String(val));
    const path=url.pathname;
    const caps={api_version:"1",mode:"schedule",live_positions:false,schedule_routing:false};
    const payload=path.endsWith("/capabilities") ? caps : path.endsWith("/config") ? {...caps,map:{raster_url:""},polling:{minimum_seconds:30}} :
      path.endsWith("/departures") ? {api_version:"1",departures:[{route:"277D",scheduled_departure:now+400},{route:"Expired",scheduled_departure:now-60}]} :
      path.endsWith("/stops") ? {api_version:"1",stops:[{stop_id:"a-stop",stop_name:"Chadarghat",stop_lat:"17.385",stop_lon:"78.489"}]} :
      path.endsWith("/transitgo-live") ? {enabled:true,feed_time:now,truncated:false,vehicles:[]} : null;
    if(!payload) throw Error("Unexpected API path: "+path);
    return {ok:true,status:200,json:async()=>payload,headers:new Headers()} as Response;
  });
  const screen=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Map stop a-stop"})).toBeTruthy());
  expect(fetcher.mock.calls.some(([r])=>String(r).endsWith("/departures"))).toBe(false);
  await fireEvent.press(screen.getByRole("button",{name:"Map stop a-stop"}));
  await waitFor(()=>expect(screen.getByText("Upcoming scheduled departures")).toBeTruthy());
  expect(screen.getByText("Chadarghat")).toBeTruthy();
  expect(screen.getByText(/277D · .* IST/)).toBeTruthy();
  expect(screen.queryByText(/Expired/)).toBeNull();
  expect(screen.getByText("Timetable only, not a live prediction.")).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole("button",{name:"View stop timetable"}));
  expect(mockPush).toHaveBeenLastCalledWith({pathname:"/stop/[id]",params:{id:"a-stop"}});
});
