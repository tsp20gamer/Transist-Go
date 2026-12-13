"""Explicit experimental overlays, preserving scheduled itinerary times and ranking."""
from datetime import datetime
import time

def attach_experimental(result,service,now=None):
    now=time.time() if now is None else now
    for journey in result['itineraries']:
        risks=[]
        for i,leg in enumerate(journey['legs']):
            prediction=next((p for p in service.arrivals(leg['to']['stop_id'],now) if p['trip_id']==leg['trip_id'] and p['service_date']==leg['service_date'] and str(p['stop_sequence'])==str(leg['to_sequence'])),None)
            leg['transitgo_estimate']=prediction
            candidate=(leg.get('live') or {}).get('predicted_arrival')
            source='provider_predicted' if candidate else None
            if prediction and not candidate:candidate=prediction['predicted_arrival'];source='transitgo_experimental'
            if candidate and i+1<len(journey['legs']):
                available=datetime.fromisoformat(journey['legs'][i+1]['departure']).timestamp()-candidate
                risks.append({'transfer_stop_id':leg['to']['stop_id'],'prediction_source':source,'expected_connection_seconds':round(available),'minimum_transfer_seconds':result['min_transfer_seconds'],'status':'potential_missed_transfer' if available<result['min_transfer_seconds'] else 'scheduled_connection_currently_supported','experimental':True})
        journey['prediction_analysis']={'transfer_risks':risks,'ranking_changed':False,'policy':'Scheduled ordering preserved. Predictions and connection risks are experimental overlays.','generated_at':int(now)}
    return result
