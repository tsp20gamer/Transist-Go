"""Explainable abstaining ETA baselines. No trained model or calibrated uncertainty."""
import hashlib,statistics,time
from datetime import datetime
from ..db import IST
from .gps import finite

def empty_prediction(vehicle,trip,stop,now,reason):
    stamp=vehicle.get('timestamp');sid=stop.get('stop_id');tid=trip.get('trip_id') if trip else vehicle.get('trip_id')
    return {'prediction_id':None,'classification':'unavailable','predicted_arrival':None,'generated_at':int(now),'source_gps_timestamp':stamp,'method':None,'vehicle_id':vehicle.get('id'),'route_id':trip.get('route_id') if trip else vehicle.get('route_id'),'trip_id':tid,'service_date':vehicle.get('service_date'),'stop_id':sid,'stop_sequence':stop.get('stop_sequence'),'eligibility':'insufficient_evidence','reason':reason,'uncertainty_range':None,'uncertainty_note':'No calibrated ground-truth error distribution.','data_quality':[],'independently_validated':False,'scheduled_arrival':None,'delay_seconds':None,'methods_evaluated':['scheduled','schedule_delay','remaining_distance_over_reported_speed','recent_route_progress_speed','historical_segment_times','observed_dwell']}

def predict(processed,association,stop,history,geometry,trip,now=None,historical=None):
    now=time.time() if now is None else now;v={**processed['raw'],'timestamp':processed['normalized_timestamp']};out=empty_prediction(v,trip,stop,now,'Insufficient evidence for an independent ETA.')
    try:
        day=datetime.strptime(v.get('service_date') or '','%Y%m%d').date();midnight=datetime.combine(day,datetime.min.time(),IST).timestamp()
        if stop.get('arrival_secs') is not None:out['scheduled_arrival']=int(midnight+stop['arrival_secs'])
    except ValueError:pass
    def reject(reason):out['reason']=reason;out['data_quality']=processed['quality_flags'];return out
    if association['association_method']!='source_confirmed':return reject('An independently unvalidated or unknown route assignment cannot generate a passenger ETA.')
    if processed['freshness']!='LIVE':return reject('GPS observation is delayed, stale or missing.')
    if any(f in processed['quality_flags'] for f in ['impossible_movement','out_of_order','timestamp_collision','speed_disagreement','heading_disagreement']):return reject('Observation quality contradicts a reliable motion estimate.')
    if processed['movement_status'] in ('stationary','reported_stopped') or v.get('speed') == 0:return reject('Stationary or reported-stopped vehicle; departure and dwell duration are unknown.')
    shape=trip['shape_id'];p=association.get('projection');target=geometry.project(shape,float(stop.get('stop_lon') or 'nan'),float(stop.get('stop_lat') or 'nan')) if finite_coord(stop) else None
    if not p or not target or target['distance_m']>250 or target['ambiguous_geometry']:return reject('Stop or vehicle cannot be reliably placed on the ordered shape.')
    remaining=target['progress_m']-p['progress_m'];out['remaining_distance_m']=round(remaining)
    if remaining<=30:return reject('Stop already passed, or too close to distinguish an arrival.')
    if remaining>30000:return reject('Prediction horizon exceeds the experimental distance bound.')
    points=[]
    for raw in history:
        if raw.get('trip_id')!=v.get('trip_id') or raw.get('route_id')!=v.get('route_id') or raw.get('service_date')!=v.get('service_date') or not 0<=v['timestamp']-raw['timestamp']<=300:continue
        proj=geometry.project(shape,raw['lon'],raw['lat'])
        if proj and proj['distance_m']<=250 and not proj['ambiguous_geometry']:points.append((raw['timestamp'],proj['progress_m']))
    if len(points)<3 or points[-1][0]-points[0][0]<45:return reject('At least three accepted observations spanning 45 seconds are required.')
    rates=[]
    for a,b in zip(points,points[1:]):
        dt=b[0]-a[0];delta=b[1]-a[1]
        if delta < -20:return reject('Route progress is inconsistent with the assigned direction.')
        if 10<=dt<=180 and 10<=delta<=55*dt:rates.append(delta/dt)
    if len(rates)<2:return reject('Recent observations do not establish a stable forward travel rate.')
    speed=statistics.median(rates)
    if not 1<=speed<=35:return reject('Observed speed is too slow or implausible for this baseline.')
    predicted=v['timestamp']+remaining/speed;method='recent_route_progress_speed';support={'speed_mps':round(speed,2),'accepted_intervals':len(rates),'history_span_seconds':points[-1][0]-points[0][0],'stop_dwell_seconds':None,'traffic_note':'Recent segment rate includes observed slowing; no external congestion model.'}
    # Optional historical evidence is usable only under an explicit permission and earlier training period.
    if historical and historical.get('authorised') and historical.get('count',0)>=20 and historical.get('training_end',now)>=now:
        support['historical_rejected']='Training period overlaps the prediction instant.'
    elif historical and historical.get('authorised') and historical.get('count',0)>=20 and historical.get('training_end',now)<points[0][0] and historical.get('route_id')==trip['route_id'] and historical.get('shape_id')==shape and historical.get('segment_index')==p['segment_index'] and historical.get('target_stop_id')==stop['stop_id'] and historical.get('remaining_seconds',0)>0:
        predicted=v['timestamp']+historical['remaining_seconds'];method='authorised_historical_segment_time'
    # Schedule-delay candidate from a recently crossed call; this is an estimated passage, not observed arrival ground truth.
    delay_candidate=None
    if out['scheduled_arrival'] is not None:
        for anchor in trip.get('stops',[]):
            if anchor.get('arrival_secs') is None or not finite_coord(anchor):continue
            ap=geometry.project(shape,float(anchor['stop_lon']),float(anchor['stop_lat']))
            if not ap or ap['distance_m']>250 or ap['ambiguous_geometry']:continue
            for a,b in zip(points,points[1:]):
                if a[1]<=ap['progress_m']<b[1] and 0<b[0]-a[0]<=90:
                    crossing=a[0]+(ap['progress_m']-a[1])/(b[1]-a[1])*(b[0]-a[0])
                    delay_candidate=out['scheduled_arrival']+crossing-(midnight+anchor['arrival_secs'])
    if delay_candidate is not None:support['schedule_delay_candidate_arrival']=int(delay_candidate);support['schedule_delay_candidate_note']='Estimated passage adjustment, not actual arrival; distance baseline remains selected.'
    if not now+15<=predicted<=now+1800:return reject('Predicted arrival is past, too near, or beyond the 30-minute experimental horizon.')
    out.update(prediction_id=hashlib.sha256(f"{v['id']}:{v['timestamp']}:{trip['trip_id']}:{stop['stop_id']}:{stop['stop_sequence']}:{method}".encode()).hexdigest()[:24],classification='transitgo_experimental',predicted_arrival=int(round(predicted/30)*30),method=method,eligibility='experimental_only',reason='Unvalidated estimate; excluded from public recommendations.',supporting_evidence=support,data_quality=processed['quality_flags'])
    if out['scheduled_arrival'] is not None:out['delay_seconds']=out['predicted_arrival']-out['scheduled_arrival']
    return out

def finite_coord(stop):
    try:return bool(stop.get('stop_lon') and stop.get('stop_lat')) and finite(float(stop['stop_lon']),-180,180) and finite(float(stop['stop_lat']),-90,90)
    except (ValueError,TypeError):return False
