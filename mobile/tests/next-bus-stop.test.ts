import type {StopRecord,VehiclePosition} from "../../shared/contracts";
import {nextBusStop} from "../src/logic/nextBusStop";
import {archivedLivePattern} from "../src/archive/client";
import {bundledShape} from "../src/archive/shapes";
const path=[[78.5,17.40],[78.5,17.41],[78.5,17.42]];
const stops:StopRecord[] = [17.40,17.41,17.42].map((lat,i)=>({stop_id:"s"+i,stop_name:"Stop "+i,stop_lat:String(lat),stop_lon:"78.5"}));
const v:VehiclePosition={id:"a",lat:17.407,lon:78.5,timestamp:1000,bearing:0,speed:10};
test("finds the next stop along the published direction, with ETA from observed speed and time",()=>{
 const r=nextBusStop(v,1004,path,stops);
 expect(r?.stop.stop_name).toBe("Stop 1");
 expect(r?.remainingM).toBe(334);
 expect(r?.arrival).toBe(1033);
});
test("hides ETA when speed is absent or the vehicle is stopped",()=>{
 expect(nextBusStop({...v,speed:0},1004,path,stops)).toMatchObject({stop:{stop_name:"Stop 1"},arrival:null});
});
test.each([{bearing:180},{timestamp:950},{lat:17.423},{lon:78.51},{bearing:null}])("does not estimate an uncertain observation: %j",changes=>{
 expect(nextBusStop({...v,...changes},1004,path,stops)).toBeNull();
});
test("suppresses estimates already due and ambiguous overlapping route segments",()=>{
 expect(nextBusStop({...v,speed:20},1035,path,stops)).toBeNull();
 const repeated=[...path,[78.52,17.42],[78.52,17.40],[78.5,17.40],[78.5,17.41]];
 expect(nextBusStop(v,1004,repeated,stops)).toBeNull();
});
test("uses a real exact matching published route and rejects unknown route IDs",()=>{
 const p=archivedLivePattern("00OqzfuB");
 expect(p).not.toBeNull();
 expect(bundledShape("00OqzfuB",p!.tripId,p!.stops)?.features[0].geometry.coordinates.length).toBeGreaterThan(2);
 expect(archivedLivePattern("__proto__")).toBeNull();
 expect(archivedLivePattern("missing route")).toBeNull();
});
