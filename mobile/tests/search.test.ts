import { searchHits,searchTerm,nextCursor,matchingLiveBuses } from "../src/logic/search";

test("search sanitizes pasted input, invalid navigation IDs and duplicates",()=>{
 expect(searchTerm("  277D  \t 🚌\ud800")).toBe("277D 🚌");
 const clean={kind:"route",id:"00OqzfuB",name:"277D"};
 expect(searchHits([clean,null,clean,{...clean,id:""},{...clean,id:"../routes"},{...clean,id:"\udfff"},{...clean,kind:"unknown"},{...clean,name:{}}])).toEqual([clean]);
 expect(nextCursor(30,0)).toBe(30);
 for(const raw of ["30",-1,null,0,2.5,100001]) expect(nextCursor(raw,0)).toBeUndefined();
 expect(nextCursor(30,30)).toBeUndefined();
});
test("search only assigns route numbers after an exact timetable ID match",()=>{
 const bus={id:"bus-ident",lat:17.4,lon:78.5,timestamp:100,route_id:"00OqzfuB"};
 expect(matchingLiveBuses([bus,{...bus,id:"unknown",route_id:null}],"277d")).toEqual([bus]);
 expect(matchingLiveBuses([{...bus,route_id:"00OqzfuC"}],"277d")).toEqual([]);
});
