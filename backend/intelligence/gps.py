"""Raw-preserving, bounded-memory GPS validation. Processed coordinates are estimates."""
import math
import statistics
import time
from collections import OrderedDict, deque
from datetime import datetime
from ..providers import freshness

def normalized_timestamp(value):
    if isinstance(value,bool) or value is None:return None
    try:
        if isinstance(value,str) and ('T' in value):
            date=datetime.fromisoformat(value.replace('Z','+00:00'))
            if date.tzinfo is None:return None
            value=date.timestamp()
        value=float(value)
        if value>1e12:value/=1000  # Explicitly recognised Unix milliseconds.
        return int(value) if math.isfinite(value) and value>0 and value.is_integer() else None
    except (TypeError,ValueError,OverflowError):return None

def finite(value,low,high):
    return isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and low<=value<=high

def metres(a,b):
    lat1,lat2=map(math.radians,(a[1],b[1]));dlat=lat2-lat1;dlon=math.radians(b[0]-a[0])
    x=math.sin(dlat/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2
    return 6371000*2*math.asin(min(1,math.sqrt(x)))

def bearing(a,b):
    y=math.sin(math.radians(b[0]-a[0]))*math.cos(math.radians(b[1]))
    x=math.cos(math.radians(a[1]))*math.sin(math.radians(b[1]))-math.sin(math.radians(a[1]))*math.cos(math.radians(b[1]))*math.cos(math.radians(b[0]-a[0]))
    return math.degrees(math.atan2(y,x))%360

def heading_delta(a,b):return abs((a-b+180)%360-180)

class GPSProcessor:
    def __init__(self,max_vehicles=12000,points=8):
        self.histories=OrderedDict();self.max_vehicles=max_vehicles;self.points=points
    def process(self,raw,now=None):
        now=time.time() if now is None else now
        v=dict(raw);stamp=normalized_timestamp(v.get('timestamp'));flags=[]
        if stamp is None:flags.append('missing_or_invalid_timestamp')
        elif stamp>now+5:flags.append('future_timestamp')
        coords=finite(v.get('lat'),-90,90) and finite(v.get('lon'),-180,180)
        if not coords:flags.append('invalid_coordinates')
        elif v['lat']==0 and v['lon']==0:flags.append('zero_coordinate_suspect')
        if v.get('speed') is not None and not finite(v['speed'],0,55):flags.append('invalid_reported_speed')
        if v.get('bearing') is not None and not finite(v['bearing'],0,360):flags.append('invalid_reported_heading')
        if not isinstance(v.get('id'),(str,int)) or isinstance(v.get('id'),bool) or not str(v.get('id','')).strip():flags.append('invalid_vehicle_id')
        valid=not any(f in flags for f in ['missing_or_invalid_timestamp','future_timestamp','invalid_coordinates','zero_coordinate_suspect','invalid_vehicle_id'])
        key=str(v.get('id',''));history=self.histories.get(key,deque(maxlen=self.points));previous=history[-1] if history else None
        derived_speed=None;derived_heading=None;accept=valid and bool(key)
        if valid and previous:
            dt=stamp-previous['timestamp'];d=metres((previous['lon'],previous['lat']),(v['lon'],v['lat']))
            if dt<0:flags.append('out_of_order');accept=False
            elif dt==0:
                flags.append('duplicate' if d<.01 else 'timestamp_collision');accept=False
            elif d>55*dt+50:flags.append('impossible_movement');accept=False
            elif dt<=300:
                derived_speed=d/dt
                if d>=25:derived_heading=bearing((previous['lon'],previous['lat']),(v['lon'],v['lat']))
                if derived_speed>1 and finite(v.get('speed'),0,55) and abs(v['speed']-derived_speed)>max(8,derived_speed):flags.append('speed_disagreement')
                if derived_heading is not None and finite(v.get('bearing'),0,360) and heading_delta(derived_heading,v['bearing'])>90:flags.append('heading_disagreement')
        if accept:
            point={**v,'timestamp':stamp};history.append(point);self.histories[key]=history;self.histories.move_to_end(key)
            while len(self.histories)>self.max_vehicles:self.histories.popitem(last=False)
        usable=list(history)
        stationary=len(usable)>=3 and usable[-1]['timestamp']-usable[0]['timestamp']>=45 and max(metres((p['lon'],p['lat']),(usable[-1]['lon'],usable[-1]['lat'])) for p in usable)<=20
        recent=usable[-3:]
        filtered=None
        if len(recent)>=3 and max(metres((p['lon'],p['lat']),(recent[-1]['lon'],recent[-1]['lat'])) for p in recent)<=20:
            filtered={'lat':statistics.median(p['lat'] for p in recent),'lon':statistics.median(p['lon'] for p in recent),'kind':'estimated_median_display_only','used_for_predictions':False}
        category,age=freshness(stamp,now)
        return {'raw':v,'normalized_timestamp':stamp,'valid':valid,'accepted':accept,'quality_flags':flags,'freshness':category,'age_seconds':age,'derived_speed_mps':derived_speed,'derived_heading':derived_heading,'movement_status':'stationary' if stationary else 'moving' if derived_speed is not None and derived_speed>=1 else 'reported_stopped' if v.get('speed')==0 else 'unknown','processed_position':filtered,'history_points':len(usable)}
    def history(self,vehicle_id):return list(self.histories.get(str(vehicle_id),()))
