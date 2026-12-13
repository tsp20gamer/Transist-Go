"""Shared bounded experimental processing; consumes the provider cache, never polls it."""
import json,os,threading,time
from collections import Counter
from pathlib import Path
from ..db import ROOT
from .gps import GPSProcessor
from .geometry import GeometryIndex
from .matching import RouteMatcher
from .eta import predict
from .history import HistoryStore,RetentionPolicy,FIELDS

def configured_history():
    if os.getenv('TRANSITGO_HISTORY_ENABLED','0')!='1':return HistoryStore(ROOT/'data/history.sqlite')
    path=os.getenv('TRANSITGO_HISTORY_PERMISSION_FILE')
    if not path:raise PermissionError('Live history requires an explicit approved permission record.')
    data=json.loads(Path(path).read_text())
    policy=RetentionPolicy(enabled=True,permission_ref=data.get('permission_ref'),retention_days=data.get('retention_days',0),approved_retention_days=data.get('approved_retention_days',0),approved_fields=frozenset(data.get('approved_fields',[])))
    return HistoryStore(ROOT/'data/history.sqlite',policy)

class IntelligenceService:
    def __init__(self,geometry=None,history_store=None):
        self.geometry=geometry or GeometryIndex();self.matcher=RouteMatcher(self.geometry);self.gps=GPSProcessor()
        self.history_store=history_store or configured_history();self.lock=threading.RLock();self.results={};self.predictions={};self.summary={};self.offset=0;self.received=None
    def observe_snapshot(self,vehicles,received_at,now=None,inference_budget=60):
        now=time.time() if now is None else now;started=time.perf_counter()
        with self.lock:
            if received_at==self.received:return self.summary
            self.received=received_at;processed={};flags=Counter();fresh=Counter()
            for v in list(vehicles.values())[:12000]:
                p=self.gps.process(v,now);processed[v['id']]=p;flags.update(p['quality_flags']);fresh[p['freshness']]+=1
            eligible=[v for v in vehicles.values() if not v.get('trip_id') and processed.get(v['id'],{}).get('freshness')=='LIVE']
            chosen={v['id'] for v in (eligible[self.offset:self.offset+inference_budget] if eligible else [])}
            self.offset=(self.offset+inference_budget)%max(1,len(eligible));associations=Counter();issues=Counter();results={};predictions={};history_records=[]
            for vid,p in processed.items():
                v=p['raw'];do_match=bool(v.get('trip_id')) or vid in chosen
                association=self.matcher.associate(p,self.gps.history(vid),infer=vid in chosen) if do_match else {'association_method':'unknown','score':None,'score_kind':'uncalibrated_heuristic','ambiguous':False,'candidates':[],'evidence':['inference_not_sampled_this_cycle'],'projection':None,'trip':None,'public_recommendation_eligible':False}
                associations[association['association_method']]+=1;issues.update(association['evidence'])
                result={'observation':p,'association':association,'predictions':[]}
                if association['association_method']=='source_confirmed' and p['freshness']=='LIVE':
                    trip=self.matcher.trip(v['trip_id']);remaining=[]
                    for stop in trip['stops']:
                        if not stop.get('stop_lat') or not stop.get('stop_lon'):continue
                        pr=self.geometry.project(trip['shape_id'],float(stop['stop_lon']),float(stop['stop_lat']))
                        if pr and not pr['ambiguous_geometry'] and pr['distance_m']<=250 and pr['progress_m']>association['projection']['progress_m']+30:remaining.append((pr['progress_m'],stop))
                    for _,stop in sorted(remaining,key=lambda x:x[0])[:5]:
                        eta=predict(p,association,stop,self.gps.history(vid),self.geometry,trip,now)
                        result['predictions'].append(eta)
                        if eta['eligibility']=='experimental_only':predictions.setdefault(stop['stop_id'],[]).append(eta)
                results[vid]=result
                if self.history_store.policy.enabled and p['accepted']:
                    projection=association.get('projection') or {};trip=association.get('trip') or {}
                    record={k:v.get(k) for k in ['id','lat','lon','speed','bearing','trip_id','route_id','service_date']}
                    record.update(timestamp=p['normalized_timestamp'],association_method=association['association_method'],shape_id=trip.get('shape_id'),progress_m=projection.get('progress_m'),segment_index=projection.get('segment_index'),quality_flags=p['quality_flags'],provenance='permitted_upstream')
                    history_records.append(record)
            if history_records:
                for i in range(0,len(history_records),1000):self.history_store.insert_batch(history_records[i:i+1000],now)
            self.results=results;self.predictions=predictions
            self.summary={'records':len(processed),'valid_observations':sum(p['valid'] for p in processed.values()),'accepted_observations':sum(p['accepted'] for p in processed.values()),'freshness':dict(fresh),'quality_flags':dict(flags),'associations':dict(associations),'source_confirmed_by_freshness':dict(Counter(r['observation']['freshness'] for r in results.values() if r['association']['association_method']=='source_confirmed')),'association_evidence_counts':dict(issues),'inference_sampled':len(chosen),'inference_candidates_total':len(eligible),'inference_budget_per_snapshot':inference_budget,'evaluated_stop_forecast_opportunities':sum(len(r['predictions']) for r in results.values()),'experimental_predictions':sum(len(p) for p in predictions.values()),'prediction_methods':dict(Counter(p['method'] for batch in predictions.values() for p in batch)),'vehicles_with_experimental_predictions':len({p['vehicle_id'] for batch in predictions.values() for p in batch}),'abstention_reasons':dict(Counter(p['reason'] for result in results.values() for p in result['predictions'] if p['predicted_arrival'] is None)),'independently_validated_predictions':0,'history_collection_enabled':self.history_store.policy.enabled,'processed_at':int(now),'feed_received_at':received_at,'processing_ms':round((time.perf_counter()-started)*1000,2),'position_policy':'Raw GPS markers preserved; estimated projection/median never replaces GPS.'}
            return self.summary
    def vehicle(self,vehicle_id,now=None):
        now=time.time() if now is None else now
        with self.lock:
            result=self.results.get(vehicle_id)
            if not result:return None
            # Never return an ageing experimental forecast as currently eligible.
            import copy
            out=copy.deepcopy(result);stamp=out['observation']['normalized_timestamp']
            from ..providers import freshness
            category,age=freshness(stamp,now)
            out['observation'].update(freshness=category,age_seconds=age)
            if stamp is None or now-stamp>90:
                for prediction in out['predictions']:
                    prediction.update(eligibility='insufficient_evidence',classification='unavailable',predicted_arrival=None,reason='GPS expired after prediction generation.')
            return out
    def arrivals(self,stop_id,now=None):
        now=time.time() if now is None else now
        with self.lock:return [p for p in self.predictions.get(stop_id,[]) if 0<=now-p['source_gps_timestamp']<=90 and p['predicted_arrival']>now]

_service=None
_service_lock=threading.Lock()
def service():
    global _service
    with _service_lock:
        if _service is None:_service=IntelligenceService()
    return _service
