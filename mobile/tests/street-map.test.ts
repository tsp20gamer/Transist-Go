import {mapMode, STREET_STYLE, MAP_MARKER_RADIUS} from "../src/map/basemap";
import {hasBundledShape,bundledShape} from "../src/archive/shapes";

test("street tiles do not depend on whether the bus GPS feed is available",()=>{
 expect(STREET_STYLE).toBe("https://tiles.openfreemap.org/styles/liberty");
 expect(mapMode({online:true,demo:false,streetRequested:true,streetFailed:false})).toBe("street");
});
test.each([{online:false},{demo:true},{streetRequested:false},{streetFailed:true}])(
 "stops-only mode avoids street tiles when %j",flags=>{
  expect(mapMode({online:true,demo:false,streetRequested:true,streetFailed:false,...flags})).toBe("stops");
 }
);
test("a published 277D route shape keeps its real ordered path and doesn't invent missing geometry",()=>{
 const route="00OqzfuB",trip="41734595";
 expect(hasBundledShape(route,trip)).toBe(true);
 const shape=bundledShape(route,trip,[]);
 expect(shape?.features[0].geometry.coordinates.length).toBeGreaterThan(10);
 expect(shape?.features[0].geometry.coordinates[0][0]).toBeGreaterThan(78);
 expect(bundledShape("different-route",trip,[])).toBeNull();
 expect(bundledShape(route,"__proto__",[])).toBeNull();
});

test("bus group rings and stop clusters cannot dominate street labels",()=>{
  expect(MAP_MARKER_RADIUS.busCluster).toBeLessThanOrEqual(7);
  expect(MAP_MARKER_RADIUS.bus).toBeLessThanOrEqual(4);
  expect(MAP_MARKER_RADIUS.stopCluster).toBeLessThanOrEqual(4);
});
