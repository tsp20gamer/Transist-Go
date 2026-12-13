import React from "react";
import {render,fireEvent} from "@testing-library/react-native";
import NativeMap from "../src/map/NativeMap";

const mockEaseTo=jest.fn();
let mockBusLayer: Record<string,unknown> | undefined;
let mockImages: Record<string,string>;
jest.mock("../src/hooks/runtime",()=>({useRuntime:()=>({colors:{dark:false,primary:"#087f66"}})}));
jest.mock("@maplibre/maplibre-react-native",()=>{
 const {View}=require("react-native");
 const React=require("react");
 return {
  Map:({children}:any)=><View>{children}</View>,
  Camera:React.forwardRef((_:unknown,ref:unknown)=>{
    React.useImperativeHandle(ref,()=>({easeTo:mockEaseTo})); return null;
  }),
  Images:({images}:any)=>{mockImages=images;return null;},
  Layer:(props:any)=>{if(props.id==="bus-icons")mockBusLayer=props;return null;},
  GeoJSONSource:({id,children,onPress}:any)=><View testID={id} onPress={onPress}>{children}</View>,
  TransformRequestManager:{addHeader:jest.fn(),removeHeader:jest.fn()},
 };
});
test("shows a compact bus for vehicles and a bus-plus symbol for clusters",async()=>{
 const onVehicle=jest.fn(), n=Date.now()/1000;
 const r=await render(<NativeMap stops={[]} vehicles={[{id:"bus-reported",lat:17.4,lon:78.5,timestamp:n}]}
  now={n} geometry={null} mode="street" initialCenter={[78.5,17.4]} scope="Hyderabad"
  center={null} zoom={11} onBounds={jest.fn()} onZoom={jest.fn()} onStop={jest.fn()} onVehicle={onVehicle} onFail={jest.fn()}/>);
 expect(mockBusLayer?.type).toBe("symbol");
 expect(mockBusLayer?.filter).toBeUndefined();
 const layout=mockBusLayer?.layout as Record<string,unknown>;
 expect(layout["icon-image"]).toEqual(["case",["has","point_count"],"bus-group",["==",["get","freshness"],"LIVE"],"bus-live","bus-older"]);
 expect(64*(layout["icon-size"] as number)).toBeLessThanOrEqual(22);
 for(const key of ["bus-live","bus-older","bus-group"]){
  const image=Buffer.from(mockImages[key].split(",")[1],"base64");
  expect(image.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(image.readUInt32BE(16)).toBe(64);
  expect(image.readUInt32BE(20)).toBe(64);
 }
 expect(mockImages["bus-group"]).not.toBe(mockImages["bus-live"]);
 const validate=require("@maplibre/maplibre-gl-style-spec").validateStyleMin;
 expect(validate({version:8,sources:{buses:{type:"geojson",data:{type:"FeatureCollection",features:[]}}},layers:[{...mockBusLayer,source:"buses"}]})).toEqual([]);
 const bytes=Buffer.from(mockImages["bus-live"].split(",")[1],"base64");
 expect(bytes.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
 expect(bytes.readUInt32BE(16)).toBe(64);
 await fireEvent.press(r.getByTestId("buses"), {nativeEvent:{features:[{properties:{id:"bus-reported"}}]}});
 expect(onVehicle).toHaveBeenCalledWith("bus-reported");
 onVehicle.mockClear();
 await fireEvent.press(r.getByTestId("buses"), {nativeEvent:{features:[{properties:{point_count:2},geometry:{type:"Point",coordinates:[78.5,17.4]}}]}});
 expect(onVehicle).not.toHaveBeenCalled();
 expect(mockEaseTo).toHaveBeenCalledWith({center:[78.5,17.4],zoom:12,duration:150});
});
