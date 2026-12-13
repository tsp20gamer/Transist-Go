// Synthetic contract fixtures only; no real observed arrivals or bus positions.
import {it,expect,vi} from 'vitest';
import {arrivalDisplay,eligiblePrediction} from './predictions';
import {staticItinerary,type Itinerary} from './planner';
import {TransitGoClient} from '../../shared/client';
import type {Arrival,Prediction} from './contracts/api-v1.generated';
const prediction={classification:'transitgo_experimental',predicted_arrival:1200,generated_at:1000,source_gps_timestamp:990,eligibility:'experimental_only',reason:'synthetic',stop_id:'S'} as Prediction;
const arrival={trip_id:'t',route_id:'r',route:'fixture',stop_id:'S',service_date:'20261126',stop_sequence:'2',scheduled_arrival:1150,scheduled_departure:1150,transitgo_estimate:prediction,provider_prediction:null} as Arrival;
it('labels experimental estimates and falls back when GPS ages',()=>{
 expect(arrivalDisplay(arrival,1000).label).toBe('TransitGo experimental');
 expect(arrivalDisplay(arrival,1100).label).toBe('Scheduled');
 expect(eligiblePrediction({...prediction,source_gps_timestamp:null},1000)).toBe(false);
 expect(arrivalDisplay({...arrival,provider_prediction:{...prediction,classification:'provider_predicted',eligibility:'provider'}},1000).label).toBe('Provider prediction');
});
it('removes every live estimate and risk overlay from offline saves',()=>{
 const j={id:'synthetic',legs:[{live:{status:'provider_predicted'},transitgo_estimate:prediction}],prediction_analysis:{transfer_risks:[{status:'potential_missed_transfer'}]}} as unknown as Itinerary;
 const staticRecord=staticItinerary(j);
 expect(staticRecord.legs[0].transitgo_estimate).toBeNull();expect(staticRecord.prediction_analysis).toBeUndefined();expect(staticRecord.legs[0].live.status).toBe('unavailable');
});
it('shared client works without browser storage and encodes vehicle identifiers',async()=>{
 const transport=vi.fn().mockResolvedValue({ok:true,json:async()=>({api_version:'1',mode:'schedule',vehicles:[]})});
 const client=new TransitGoClient('https://fixture.invalid/api/v1',null,transport);
 await client.vehicles();expect(transport.mock.calls[0][0]).toBe('https://fixture.invalid/api/v1/vehicles?cursor=0');
 await client.vehicle('id/with spaces');expect(transport.mock.calls[1][0]).toContain('id%2Fwith%20spaces');
 expect(transport.mock.calls[0][1].headers).toEqual({});
});
it('shared client propagates cancellation and errors without invented predictions',async()=>{
 const controller=new AbortController();controller.abort();
 const transport=vi.fn().mockResolvedValue({ok:false,json:async()=>({detail:'Private evaluation requires its access token'})});
 await expect(new TransitGoClient('/api/v1',null,transport).status(controller.signal)).rejects.toThrow('Private evaluation');
 expect(transport.mock.calls[0][1].signal.aborted).toBe(true);
});
it('does not invoke the fetch transport with the SDK instance as its receiver',async()=>{
 let receiver:unknown='not-called';
 const transport=function(this:unknown){receiver=this;return Promise.resolve({ok:true,json:async()=>({api_version:'1'})});};
 await new TransitGoClient('/api/v1',null,transport as unknown as typeof fetch).capabilities();
 expect(receiver).toBeUndefined();
});
it('rejects incompatible API contract versions',async()=>{
 const transport=vi.fn().mockResolvedValue({ok:true,json:async()=>({api_version:'2'})});
 await expect(new TransitGoClient('/api/v1',null,transport).capabilities()).rejects.toThrow('Unsupported TransitGo API version');
});
