import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {RuntimeProvider, queryClient} from "../src/hooks/runtime";
import {SelectionProvider} from "../src/map/selection";
import Map from "../src/screens/MapScreen";
import { oneShotLocation } from "../src/services/location";
jest.mock("../src/services/location",()=>({oneShotLocation:jest.fn()}));
jest.mock("../src/config/build.json",()=>({demoDefault:false,apiBaseUrl:"",localDevelopment:false,publicLiveUrl:"https://abcdefghijklmnopqrst.supabase.co"}));
jest.mock("@react-native-community/netinfo",()=>({__esModule:true,default:{configure:jest.fn(),fetch:async()=>({isConnected:true,isInternetReachable:true}),addEventListener:()=>jest.fn()}}));
const mockPush=jest.fn();
jest.mock("../src/navigation",()=>({useRouter:()=>({push:mockPush}),useIsFocused:()=>true}));
jest.mock("../src/map/NativeMapLazy",()=>({__esModule:true,default:({vehicles,center,geometry,onVehicle}: {vehicles:{id:string}[]; center:number[]|null; geometry:{features:unknown[]}|null; onVehicle:(s:string)=>void})=>{
  const {createElement,Fragment}=require("react"), {Text,Pressable}=require("react-native");
  return createElement(Fragment,null,createElement(Text,null,vehicles.map(v=>v.id).join(",")),
    center?createElement(Text,{testID:"local-map-center"},center.join(",")):null,
    geometry?.features.length?createElement(Text,{testID:"live-route-line"},"Published route line"):null,
    ...vehicles.map(v=>createElement(Pressable,{key:v.id,onPress:()=>onVehicle(v.id),accessibilityRole:"button",accessibilityLabel:"Open "+v.id})));
}}));
const url="https://abcdefghijklmnopqrst.supabase.co";
afterEach(()=>{queryClient.clear();jest.restoreAllMocks();});
test("configured build opens the live Map without credentials or a timetable backend",async()=>{
  await AsyncStorage.clear();
  const t=Math.floor(Date.now()/1000);
  jest.spyOn(global,"fetch").mockImplementation(async (endpoint,init)=>{
    if(!String(endpoint).startsWith(url)||init?.headers) throw Error("unexpected network destination");
    return {ok:true,json:async()=>({enabled:true,feed_time:t,truncated:false,vehicles:[
      {id:"fresh-bus",lat:17.4,lon:78.5,timestamp:t},{id:"old-bus",lat:17.4,lon:78.5,timestamp:t-120}
    ]})} as Response;
  });
  const r=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(r.getByText("fresh-bus")).toBeTruthy());
  expect(r.queryByText("old-bus")).toBeNull();
  expect(r.getByText("1 fresh bus position")).toBeTruthy();
  expect(r.getByText(/GPS update .* IST/)).toBeTruthy();
  expect(r.getByText("Orange bus icons · Tap bus + to zoom in")).toBeTruthy();
});

test("my location still finds the phone and updates the map when the bus feed is off",async()=>{
  await AsyncStorage.clear();
  jest.mocked(oneShotLocation).mockResolvedValueOnce({lat:17.417654,lon:78.442345,accuracy:26});
  const fetcher=jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:false,feed_time:null,truncated:false,vehicles:[]})} as Response);
  const screen=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await fireEvent.press(screen.getByRole("button",{name:"My location"}));
  await waitFor(()=>expect(screen.getByText("Blue dot: your location. Accuracy 26 m.")).toBeTruthy());
  expect(screen.getByTestId("local-map-center")).toHaveTextContent("78.442345,17.417654");
  expect(fetcher.mock.calls.every(([input])=>!String(input).includes("17.417654")&&!String(input).includes("78.442345"))).toBe(true);
});
test("location permission errors are shown even when the bus feed is off",async()=>{
  await AsyncStorage.clear();
  jest.mocked(oneShotLocation).mockRejectedValueOnce(new Error("Location permission needed."));
  jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:false,feed_time:null,truncated:false,vehicles:[]})} as Response);
  const screen=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await fireEvent.press(screen.getByRole("button",{name:"My location"}));
  await waitFor(()=>expect(screen.getByText("Location permission needed.")).toBeTruthy());
  expect(screen.queryByTestId("local-map-center")).toBeNull();
});

test.each([
  [null,"Live feed delayed · no fresh update"],
  [0,"No live buses in this area"],
  [120,"Live feed delayed · no fresh update"],
])("the map distinguishes a fresh empty viewport from a delayed feed (%j)",async (age,message)=>{
  await AsyncStorage.clear();
  const feed_time=age===null?null:Math.floor(Date.now()/1000)-age;
  jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:true,feed_time,truncated:false,vehicles:[]})} as Response);
  const screen=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(screen.getByText(message)).toBeTruthy());
  if(age!==0) expect(screen.queryByText(/GPS update .* IST/)).toBeNull();
});

test("compact bus tap opens exact scheduled route; unknown route never guesses", async ()=>{
  await AsyncStorage.clear();
  const t=Math.floor(Date.now()/1000);
  jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:true,feed_time:t,truncated:false,vehicles:[
    {id:"fresh-bus",lat:17.4,lon:78.5,timestamp:t,route_id:"00OqzfuB",speed:10,bearing:120},
    {id:"no-route-bus",lat:17.42,lon:78.52,timestamp:t}
  ]})} as Response);
  const r=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(r.getByRole("button",{name:"Open fresh-bus"})).toBeTruthy());
  await fireEvent.press(r.getByRole("button",{name:"Open fresh-bus"}));
  await waitFor(()=>expect(r.getByText("277D · live bus")).toBeTruthy());
  expect(r.getByText(/Speed: 36 km\/h/)).toBeTruthy();
  await fireEvent.press(r.getByText("View route and stops"));
  expect(mockPush).toHaveBeenLastCalledWith({pathname:"/route/[id]",params:{id:"00OqzfuB"}});
  await fireEvent.press(r.getByRole("button",{name:"Open no-route-bus"}));
  await waitFor(()=>expect(r.getByText("Route not reported for this bus.")).toBeTruthy());
  expect(r.queryByText("View route and stops")).toBeNull();
  expect(r.queryByTestId("live-route-line")).toBeNull();
});

test("search finds a live bus by the published route number in the current view",async()=>{
  await AsyncStorage.clear();
  const t=Math.floor(Date.now()/1000);
  jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:true,feed_time:t,truncated:false,vehicles:[
    {id:"fresh-bus",lat:17.4,lon:78.5,timestamp:t,route_id:"00OqzfuB"}
  ]})} as Response);
  const r=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(r.getByRole("button",{name:"Open fresh-bus"})).toBeTruthy());
  await fireEvent.press(r.getByText("Find a route, stop or live bus"));
  await fireEvent.changeText(r.getByLabelText("Find a route, stop or bus"),"  277d");
  await waitFor(()=>expect(r.getByText("277D · live bus")).toBeTruthy());
  await fireEvent.press(r.getByText("277D · live bus"));
  await waitFor(()=>expect(r.getByText("Bus details")).toBeTruthy());
  expect(r.queryByLabelText("Find a route, stop or bus")).toBeNull();
});

test("bus tap draws its published route and shows the next stop with a GPS ETA",async()=>{
 await AsyncStorage.clear();
 const t=Math.floor(Date.now()/1000);
 jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:true,feed_time:t,truncated:false,vehicles:[
   {id:"bus-forward",lat:17.38463,lon:78.489555,bearing:106.81352046611158,speed:10,timestamp:t,route_id:"00OqzfuB"}
 ]})} as Response);
 const r=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
 await waitFor(()=>expect(r.getByRole("button",{name:"Open bus-forward"})).toBeTruthy());
 await fireEvent.press(r.getByRole("button",{name:"Open bus-forward"}));
 expect(r.getByText("277D · live bus")).toBeTruthy();
 expect(r.getByText("Next stop: Chadarghat Twd Dilshuknagar")).toBeTruthy();
 expect(r.getByText(/Estimated arrival: [23] min/)).toBeTruthy();
 expect(r.getByTestId("live-route-line")).toBeTruthy();
 await fireEvent.press(r.getByText("Show route on map"));
 expect(r.queryByText("Bus details")).toBeNull();
 expect(r.getByTestId("live-route-line")).toBeTruthy();
});

test("layers hide and restore live bus icons without disrupting the feed", async()=>{
  await AsyncStorage.clear();
  const t=Math.floor(Date.now()/1000);
  jest.spyOn(global,"fetch").mockResolvedValue({ok:true,json:async()=>({enabled:true,feed_time:t,truncated:false,vehicles:[
    {id:"layer-bus",lat:17.4,lon:78.5,timestamp:t}
  ]})} as Response);
  const r=await render(<RuntimeProvider><SelectionProvider><Map/></SelectionProvider></RuntimeProvider>);
  await waitFor(()=>expect(r.getByRole("button",{name:"Open layer-bus"})).toBeTruthy());
  await fireEvent.press(r.getByRole("button",{name:"Layers"}));
  await fireEvent.press(r.getByText("Hide buses"));
  expect(r.queryByRole("button",{name:"Open layer-bus"})).toBeNull();
  expect(r.getByText("1 fresh bus position")).toBeTruthy();
  await fireEvent.press(r.getByText("Show buses"));
  expect(r.getByRole("button",{name:"Open layer-bus"})).toBeTruthy();
});
