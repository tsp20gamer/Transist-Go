// Synthetic contract/privacy fixtures only.
import {expect,it,vi} from 'vitest';
import {TransitGoClient,TransitGoApiError} from '../../shared/client';
import {observationAge,validCoordinate} from '../../shared/freshness';
import {arrivalDisplay} from './predictions';
import type {Arrival} from './contracts/api-v1.generated';
it('keeps experimental predictions out of passenger arrivals',()=>{
 const a={scheduled_arrival:1200,transitgo_estimate:{predicted_arrival:1300,source_gps_timestamp:990,eligibility:'experimental_only',classification:'transitgo_experimental'}} as Arrival;
 expect(arrivalDisplay(a,1000,false).label).toBe('Scheduled');
 expect(arrivalDisplay(a,1000,true).label).toBe('TransitGo experimental');
});
it('shared freshness rejects missing future and invalid fixes',()=>{
 expect(observationAge(null,1000).freshness).toBe('UNKNOWN');
 expect(observationAge(1001,1000).freshness).toBe('UNKNOWN');
 expect(observationAge(909,1000).freshness).toBe('DELAYED');
 expect(observationAge(699,1000).freshness).toBe('STALE');
 expect(validCoordinate('bad',17)).toBe(false);
});
it('SDK preserves retry and safe error codes without browser dependencies',async()=>{
 const transport=vi.fn().mockResolvedValue({ok:false,status:429,headers:new Headers({'Retry-After':'60'}),json:async()=>({error:{code:'rate_limited',message:'Retry later',request_id:'synthetic'}})});
 try{await new TransitGoClient('https://fixture.invalid/api/v1',null,transport).configuration();throw Error('Expected failure');}catch(e){expect(e).toBeInstanceOf(TransitGoApiError);expect((e as TransitGoApiError).retryAfterSeconds).toBe(60);}
});
it('SDK encodes static mobile endpoints and rounds permission-driven nearby requests',async()=>{
 const transport=vi.fn().mockResolvedValue({ok:true,json:async()=>({api_version:'1',mode:'schedule'})});const c=new TransitGoClient('https://fixture.invalid/api/v1',null,transport);
 await c.nearby(17.123456,78.123456);expect(transport.mock.calls[0][0]).toContain('lat=17.123&lon=78.123');
 await c.departures('stop/id','2026-11-26T08:00:00+05:30');expect(transport.mock.calls[1][0]).toContain('stop%2Fid/departures?when=');
 await expect(c.request('../private')).rejects.toThrow('relative TransitGo');
});
it('static caches strip nested live payloads while retaining GTFS stop coordinates',async()=>{
 const {staticSchedule}=await import('./offline');
 expect(staticSchedule({stops:[{stop_lat:'17',stop_lon:'78',predicted_at:100}],vehicle:{lat:17,lon:78},provider_prediction:{value:123},trip_id:'static'})).toEqual({stops:[{stop_lat:'17',stop_lon:'78'}],trip_id:'static'});
});

it('CSV neutralizes formula prefixes after whitespace without changing numeric error',async()=>{
 const {csv}=await import('./observations');
 const text=csv([{route:' \t=FORMULA()',error_seconds:-60} as never]);
 expect(text).toContain('"\' \t=FORMULA()"');expect(text).toContain('"-60"');
});
