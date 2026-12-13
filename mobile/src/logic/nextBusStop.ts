import type {StopRecord,VehiclePosition} from "../../../shared/contracts";
import {validCoordinate} from "../../../shared/freshness";

type XY=[number,number];
type Segment={a:XY;dx:number;dy:number;len:number;from:number;heading:number};
type Projection={along:number;cross:number};
export type NextBusStop={stop:StopRecord;remainingM:number;arrival:number|null};
const radians=Math.PI/180;
const distance=(x:number,y:number)=>Math.hypot(x,y);
const headingDelta=(a:number,b:number)=>Math.abs(((a-b+540)%360)-180);

const thresholds={age:65,busDistance:80,stopDistance:100,turn:60,ambiguity:18,separation:100} as const;
function project(p:XY,segments:Segment[],minAlong:number,maxCross:number,bearing?:number):Projection|null {
 const hits:Projection[]=[];
 for(const s of segments){
  if(s.from+s.len<minAlong || (bearing!==undefined&&headingDelta(bearing,s.heading)>thresholds.turn))continue;
  const t=Math.max(0,Math.min(1,((p[0]-s.a[0])*s.dx+(p[1]-s.a[1])*s.dy)/(s.len*s.len)));
  const along=s.from+s.len*t;
  if(along<minAlong)continue;
  const cross=distance(p[0]-s.a[0]-t*s.dx,p[1]-s.a[1]-t*s.dy);
  if(cross<=maxCross)hits.push({along,cross});
 }
 hits.sort((a,b)=>a.cross-b.cross);
 const best=hits[0];
 if(!best||hits.some(h=>h.cross<=best.cross+thresholds.ambiguity&&Math.abs(h.along-best.along)>thresholds.separation))return null;
 return best;
}

/** Estimate along a known published shape. Never extrapolate a vehicle past an unknown stop. */
export function nextBusStop(v:VehiclePosition,now:number,line:number[][],stops:StopRecord[]):NextBusStop|null {
 const {lat,lon,timestamp,bearing}=v;
 if(typeof lat!=="number"||typeof lon!=="number"||!validCoordinate(lon,lat)||
   typeof timestamp!=="number"||!Number.isFinite(timestamp)||now-timestamp>thresholds.age||timestamp>now+5||
   typeof bearing!=="number"||!Number.isFinite(bearing)||bearing<0||bearing>360||
   line.length<2||line.length>1200||stops.length<2||stops.length>240)return null;
 const xy=(longitude:number,latitude:number):XY=>[(longitude-lon)*111195*Math.cos(lat*radians),(latitude-lat)*111195];
 const segments:Segment[]=[];
 let length=0;
 for(let i=1;i<line.length;i++){
  const [x,y]=line[i-1], [xx,yy]=line[i];
  if(!validCoordinate(x,y)||!validCoordinate(xx,yy))return null;
  const a=xy(x,y), b=xy(xx,yy), dx=b[0]-a[0],dy=b[1]-a[1],len=distance(dx,dy);
  if(len<0.5)continue;
  segments.push({a,dx,dy,len,from:length,heading:(Math.atan2(dx,dy)/radians+360)%360});
  length+=len;
 }
 const bus=project([0,0],segments,0,thresholds.busDistance,bearing%360);
 if(!bus)return null;
 let prev=0;
 const calls:({stop:StopRecord;along:number}|null)[]=[];
 for(const stop of stops){
  const lo=Number(stop.stop_lon),la=Number(stop.stop_lat);
  const p=stop.stop_lat.trim()&&stop.stop_lon.trim()&&validCoordinate(lo,la)
    ? project(xy(lo,la),segments,Math.max(0,prev-15),thresholds.stopDistance) : null;
  if(!p){calls.push(null);continue;}
  prev=Math.max(prev,p.along);
  calls.push({stop,along:prev});
 }
 const speed=typeof v.speed==="number"&&Number.isFinite(v.speed)&&v.speed>=2&&v.speed<=28?v.speed:null;
 const threshold=bus.along+(speed===null?-15:0);
 const index=calls.findIndex(s=>s!==null&&s.along>=threshold);
 const next=calls[index];
 // An unrelated off-shape stop elsewhere on the route needn't suppress a result,
 // but don't leap over a missing call immediately before the proposed next stop.
 if(!next||(index>0&&(calls[index-1]===null||calls[index-1]!.along>=threshold)))return null;
 const remaining=Math.max(0,next.along-bus.along);
 // A stale estimate already due can't tell whether the vehicle has arrived or passed.
 const estimated=speed===null?null:timestamp+remaining/speed;
 if(estimated!==null&&estimated<now-10)return null;
 const arrival=estimated!==null&&estimated<=now+900?Math.round(Math.max(now,estimated)):null;
 return {stop:next.stop,remainingM:Math.round(remaining),arrival};
}
