/** Seconds since the actual observation, never the retrieval time. Pure web/native logic. */
export function observationAge(timestamp:number|null|undefined,now:number,thresholds=[90,300,900]){
 const age=typeof timestamp==='number' && Number.isFinite(timestamp) && timestamp>0 ? Math.floor(now-timestamp):null;
 const valid=age!==null && age>=0;
 return {age:valid?age:null,freshness:!valid?'UNKNOWN':age<=thresholds[0]?'LIVE':age<=thresholds[1]?'DELAYED':age<=thresholds[2]?'STALE':'LAST KNOWN'};
}
export function validCoordinate(lon:unknown,lat:unknown){return lon!==null && lat!==null && lon!==undefined && lat!==undefined && lon!=='' && lat!=='' && Number.isFinite(Number(lon)) && Number.isFinite(Number(lat)) && Math.abs(Number(lon))<=180 && Math.abs(Number(lat))<=90;}
