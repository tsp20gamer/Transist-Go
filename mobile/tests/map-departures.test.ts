import {mapDepartures} from "../src/logic/mapDepartures";
test("the stop card sorts valid departures, omits stale times and caps at three distinct entries",()=>{
  const row=(route:unknown,scheduled_departure:unknown)=>({route,scheduled_departure});
  const now=1796540000;
  expect(mapDepartures([
    row("19",now-1), row("2",now+3), row("3",now+4), row("1",String(now+2)),
    row("1",now+2), row("bad","tomorrow"), row("Far",now+7201), row("4",now+5),
    row("",now+1), row(5,now+1), row("infinite",Infinity), row("bool",true),
  ],now)).toEqual([{route:"1",time:now+2},{route:"2",time:now+3},{route:"3",time:now+4}]);
});
