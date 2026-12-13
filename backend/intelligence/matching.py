"""Experimental associations. Scores are heuristics, never calibrated probabilities."""
import sqlite3
from datetime import datetime,timedelta
from functools import lru_cache
from ..db import connect,IST,active_services
from .gps import finite,heading_delta,metres,bearing

class RouteMatcher:
    def __init__(self,geometry):self.geometry=geometry
    @lru_cache(maxsize=256)
    def trip(self,trip_id):
        with connect(self.geometry.database) as db:
            row=db.execute('SELECT t.*,r.route_short_name FROM trips t JOIN routes r USING(route_id) WHERE trip_id=?',(trip_id,)).fetchone()
            if not row:return None
            calls=[dict(r) for r in db.execute('SELECT st.*,s.stop_name,s.stop_lat,s.stop_lon FROM stop_times st JOIN stops s USING(stop_id) WHERE trip_id=? ORDER BY CAST(stop_sequence AS INTEGER)',(trip_id,))]
        return {**dict(row),'stops':calls}
    @lru_cache(maxsize=16)
    def services(self,day):
        with connect(self.geometry.database) as db:return active_services(db,day)
    @lru_cache(maxsize=256)
    def windows(self,shape_id):
        self.geometry.load()
        with sqlite3.connect(self.geometry.index) as db:
            db.row_factory=sqlite3.Row
            return [dict(r) for r in db.execute('SELECT * FROM trip_windows WHERE shape_id=?',(shape_id,))]
    @lru_cache(maxsize=256)
    def ordered_geometry(self,trip_id):
        trip=self.trip(trip_id);previous=None
        for stop in trip['stops']:
            try:lon,lat=float(stop.get('stop_lon') or 'nan'),float(stop.get('stop_lat') or 'nan')
            except (ValueError,TypeError):return False
            if not finite(lon,-180,180) or not finite(lat,-90,90):return False
            p=self.geometry.project(trip['shape_id'],lon,lat)
            if not p or p['distance_m']>250 or p['ambiguous_geometry']:return False
            if previous is not None and p['progress_m']<previous-50:return False
            previous=p['progress_m']
        return previous is not None
    def active_candidates(self,shape_id,stamp):
        date=datetime.fromtimestamp(stamp,IST);found=[]
        for offset in [-2,-1,0]:
            day=date.date()+timedelta(days=offset);sec=(date-datetime.combine(day,datetime.min.time(),IST)).total_seconds()
            for trip in self.windows(shape_id):
                if trip['service_id'] in self.services(day) and trip['start_secs'] is not None and trip['start_secs']-1800<=sec<=trip['end_secs']+1800:
                    found.append({**trip,'service_date':day.strftime('%Y%m%d')})
        return found
    def associate(self,processed,history=(),infer=True):
        v=processed['raw'];out={'association_method':'unknown','score':None,'score_kind':'uncalibrated_heuristic','ambiguous':False,'route_ambiguous':False,'trip_ambiguous':False,'inference_scope':None,'source_assignment':{'route_id':v.get('route_id'),'trip_id':v.get('trip_id'),'service_date':v.get('service_date')},'candidates':[],'evidence':[],'public_recommendation_eligible':False,'projection':None,'trip':None}
        if not processed['valid'] or processed['quality_flags'] and any(f in processed['quality_flags'] for f in ['impossible_movement','out_of_order','timestamp_collision']):
            out['evidence'].append('invalid_or_rejected_observation');return out
        stamp=processed['normalized_timestamp'];trip=self.trip(v.get('trip_id')) if v.get('trip_id') else None
        if trip:
            if not v.get('route_id') or trip['route_id']!=v['route_id']:out['evidence'].append('source_route_missing_or_mismatch')
            else:
                try:day=datetime.strptime(v.get('service_date') or '', '%Y%m%d').date()
                except (ValueError,TypeError):day=None
                if day is None:out['evidence'].append('source_service_date_missing_or_invalid')
                elif trip['service_id'] not in self.services(day):out['evidence'].append('source_service_not_active')
                else:
                    seconds=(datetime.fromtimestamp(stamp,IST)-datetime.combine(day,datetime.min.time(),IST)).total_seconds()
                    timed=[s for s in trip['stops'] if s.get('departure_secs') is not None]
                    if not timed or not timed[0]['departure_secs']-1800<=seconds<=timed[-1]['departure_secs']+1800:out['evidence'].append('source_service_time_inconsistent')
                    else:
                        p=self.geometry.project(trip['shape_id'],v['lon'],v['lat'])
                        if not p:out['evidence'].append('source_geometry_missing')
                        elif p['distance_m']>250:out['evidence'].append('source_off_shape')
                        elif p['ambiguous_geometry']:out['evidence'].append('source_geometry_ambiguous')
                        elif not self.ordered_geometry(trip['trip_id']):out['evidence'].append('source_stop_shape_order_inconsistent')
                        elif 'heading_disagreement' in processed['quality_flags']:out['evidence'].append('source_movement_heading_inconsistent')
                        elif finite(v.get('bearing'),0,360) and finite(v.get('speed'),1,55) and heading_delta(v['bearing'],p['heading'])>75:out['evidence'].append('source_heading_opposes_shape')
                        else:
                            out.update(association_method='source_confirmed',projection=p,trip={k:trip[k] for k in ['trip_id','route_id','shape_id','service_id','route_short_name']},evidence=['exact_source_trip_route_date','active_calendar_and_time_window','within_250m_supplied_shape','ordered_static_trip']);return out
        elif v.get('trip_id'):out['evidence'].append('source_trip_not_in_dataset')
        else:out['evidence'].append('source_trip_missing')
        if not infer or processed['freshness']!='LIVE':return out
        nearby,truncated=self.geometry.nearby(v['lon'],v['lat'])
        prior=[p for p in history if p['timestamp']<stamp and stamp-p['timestamp']<=300]
        movement=prior[-1] if prior else None
        movement_ok=bool(movement and stamp-movement['timestamp']>=15 and metres((movement['lon'],movement['lat']),(v['lon'],v['lat']))>=30)
        heading=processed.get('derived_heading') if processed.get('derived_heading') is not None else v.get('bearing')
        for shape_id,p in nearby:
            candidates=self.active_candidates(shape_id,stamp)
            if not candidates or p['ambiguous_geometry']:continue
            angle=heading_delta(heading,p['heading']) if finite(heading,0,360) else None
            if angle is not None and angle>75:continue
            progress_ok=False
            if movement_ok:
                previous=self.geometry.project(shape_id,movement['lon'],movement['lat'])
                progress_ok=bool(previous and previous['distance_m']<=250 and not previous['ambiguous_geometry'] and 20<=p['progress_m']-previous['progress_m']<=55*(stamp-movement['timestamp'])+50)
            score=.4*max(0,1-p['distance_m']/350)+(.2*max(0,1-angle/90) if angle is not None else 0)+(.25 if progress_ok else 0)+.15
            routes=sorted({t['route_id'] for t in candidates})
            for route_id in routes:
                supported=[t for t in candidates if t['route_id']==route_id]
                out['candidates'].append({'route_id':route_id,'trip_candidates':[{'trip_id':t['trip_id'],'service_date':t['service_date']} for t in supported[:8]],'trip_candidates_truncated':len(supported)>8,'shape_id':shape_id,'score':round(score,3),'distance_m':p['distance_m'],'heading_difference':angle,'progress_supported':progress_ok,'progress_m':p['progress_m'],'association_method':'experimental_inference','evidence':['near_supplied_shape','active_service_time_window']+(['compatible_heading'] if angle is not None else [])+(['multiple_observations_ordered_progress'] if progress_ok else [])})
        out['candidates'].sort(key=lambda c:c['score'],reverse=True)
        out['candidate_search_truncated']=truncated
        ranked=out['candidates'];top=ranked[0] if ranked else None
        ambiguous=bool(truncated or top and any(c['route_id']!=top['route_id'] and top['score']-c['score']<.12 for c in ranked[1:]))
        out['route_ambiguous']=ambiguous
        out['trip_ambiguous']=bool(top and (len(top['trip_candidates'])!=1 or top['trip_candidates_truncated']))
        out['ambiguous']=ambiguous or out['trip_ambiguous'];out['candidates']=ranked[:12]
        if top and top['score']>=.75 and top['progress_supported'] and top['heading_difference'] is not None and not ambiguous:
            out.update(association_method='experimental_inference',inference_scope='route_only',score=top['score'],evidence=out['evidence']+['multiple_cues_support_candidate_unvalidated'])
        elif top:out['evidence'].append('ambiguous_or_insufficient_independent_cues')
        return out
