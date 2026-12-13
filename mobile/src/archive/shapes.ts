import {validCoordinate} from "../../../shared/freshness";
import {suppliedGeometry} from "../logic/geometry";
import type {MapGeometry} from "../map/NativeMap";
type Shapes={trips:Record<string,[string,string]>;lines:Record<string,string>};
function data(){return require("./shapes.json") as Shapes;}
function pick(route:string,trip:string){
 const d=data(),row=Object.prototype.hasOwnProperty.call(d.trips,trip)?d.trips[trip]:undefined;
 return row&&row[0]===route&&Object.prototype.hasOwnProperty.call(d.lines,row[1])?d.lines[row[1]]:undefined;
}
export function hasBundledShape(route:string,trip:string){return !!pick(route,trip);}
export function bundledShape(route:string,trip:string,stops:Record<string,unknown>[]):MapGeometry|null{
 const encoded=pick(route,trip);
 if(!encoded)return null;
 let pos=0,lat=0,lon=0;
 const coordinates:number[][]=[];
 function part(){
  let n=0;
  for(let shift=0;shift<30;shift+=5){
   if(pos>=encoded!.length)return NaN;
   const c=encoded!.charCodeAt(pos++)-63;
   if(c<0||c>63)return NaN;
   n|=(c&31)<<shift;
   if(c<32)return n&1?~(n>>1):n>>1;
  }
  return NaN;
 }
 while(pos<encoded.length&&coordinates.length<1200){
  lat+=part();lon+=part();
  if(!validCoordinate(lon/1e5,lat/1e5))return null;
  coordinates.push([lon/1e5,lat/1e5]);
 }
 if(pos!==encoded.length||coordinates.length<2)return null;
 return suppliedGeometry([{geometry_status:"supplied_gtfs_shape",coordinates,stops}]);
}
