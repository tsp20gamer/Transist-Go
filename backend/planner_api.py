"""Journey planning API. Static results remain usable without any live provider."""
import math
import re
import threading
import time
from datetime import datetime
from functools import lru_cache
from typing import Protocol
from fastapi import APIRouter, HTTPException, Query, Request
from .db import connect, IST
from .routing import Router
from .corridor import distance_to_shape
from .providers import freshness

router = APIRouter(prefix='/api/planner', tags=['Journey planner'])
_engine = None
_engine_lock = threading.Lock()

def engine():
    global _engine
    with _engine_lock:
        if _engine is None: _engine = Router()
    return _engine

class MetroProvider(Protocol):
    """Install only a permitted, versioned GTFS timetable; never synthesize headways."""
    def dataset(self) -> str: ...
    def ready(self) -> bool: ...

@router.get('/sources')
def sources():
    return {'bus': {'available': True, 'source': 'TGSRTC / Reclaim statewide GTFS'}, 'scope':'TGSRTC buses only', 'metro': {'available':False,'reason':'Out of project scope; dormant compatibility field.'}, 'walking':{'available':False,'reason':'No verified pedestrian transfer graph.'}, 'timezone': 'Asia/Kolkata'}

@router.get('/stop')
def stop(stop_id: str):
    with connect() as db:
        row = db.execute('SELECT * FROM stops WHERE stop_id=?', (stop_id,)).fetchone()
        if not row: raise HTTPException(404, 'Unknown GTFS stop')
        return dict(row)

@router.get('/stops')
def autocomplete(q: str = Query('', max_length=80)):
    words = re.sub(r'\bhitec\b', 'hitech', q.strip(), flags=re.I).split()
    if not words: return []
    # Literal name matching; locality/landmark results are actual GTFS stop records.
    clauses = ' AND '.join("stop_name LIKE ? ESCAPE '\\'" for _ in words)
    escaped = [w.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') for w in words]
    with connect() as db:
        rows = db.execute(f'SELECT * FROM stops WHERE {clauses} ORDER BY CASE WHEN stop_name LIKE ? THEN 0 ELSE 1 END,length(stop_name),stop_name LIMIT 15', [f'%{w}%' for w in escaped] + [escaped[0] + '%'])
        return [dict(r) for r in rows]

def heading_consistent(vehicle, coordinates):
    if vehicle.get('bearing') is None or not vehicle.get('speed') or vehicle['speed'] < 1:
        return True  # A stationary fix has no useful travel heading.
    lon, lat = vehicle['lon'], vehicle['lat']
    scale = math.cos(math.radians(lat)); best = (float('inf'), None)
    for a, b in zip(coordinates, coordinates[1:]):
        dx, dy = (b[0]-a[0])*scale, b[1]-a[1]
        norm = dx*dx+dy*dy
        if norm == 0: continue
        px, py = (lon-a[0])*scale, lat-a[1]
        f = max(0, min(1, (px*dx+py*dy)/norm))
        d = (px-f*dx)**2+(py-f*dy)**2
        if d < best[0]: best = (d, math.degrees(math.atan2(dx,dy)) % 360)
    return best[1] is not None and abs((vehicle['bearing']-best[1]+180)%360-180) <= 75

def eligible_prediction(vehicle, prediction, leg, coordinates, now=None):
    """Fail closed on stale, mismatched or geometrically inconsistent assignments."""
    now = time.time() if now is None else now
    if freshness(vehicle.get('timestamp'), now)[0] != 'LIVE': return False
    if not all(vehicle.get(k) == leg.get(k) for k in ('trip_id', 'route_id', 'service_date')): return False
    if prediction.get('trip_id') != leg['trip_id'] or prediction.get('service_date') != leg['service_date']: return False
    if str(prediction.get('vehicle_id')) != str(vehicle.get('id')): return False
    if prediction.get('stopId') != leg['to']['stop_id'] or str(prediction.get('stopSequence')) != str(leg['to_sequence']): return False
    if not coordinates or vehicle.get('lon') is None or vehicle.get('lat') is None: return False
    if distance_to_shape((vehicle['lon'], vehicle['lat']), coordinates) > 250: return False
    if not heading_consistent(vehicle, coordinates): return False
    try:
        arrival = float(prediction['predicted_at'])
        scheduled = datetime.fromisoformat(leg['arrival']).timestamp()
        if not math.isfinite(arrival) or arrival < now or abs(arrival - scheduled) > 7200: return False
        # The dated static trip itself establishes direction through ordered calls.
        if leg['to_sequence'] <= leg['from_sequence']: return False
        if leg['service_date'] != vehicle.get('service_date'): return False
    except (ValueError, TypeError, KeyError): return False
    return True

@lru_cache(maxsize=128)
def leg_geometry(trip_id, from_sequence, to_sequence):
    with connect() as db:
        trip = db.execute('SELECT * FROM trips WHERE trip_id=?', (trip_id,)).fetchone()
        if not trip: raise ValueError('Unknown trip')
        calls = [dict(r) for r in db.execute('SELECT st.*,s.* FROM stop_times st JOIN stops s USING(stop_id) WHERE trip_id=? AND CAST(stop_sequence AS INTEGER) BETWEEN ? AND ? ORDER BY CAST(stop_sequence AS INTEGER)', (trip_id, from_sequence, to_sequence))]
        if len(calls) < 2 or int(calls[0]['stop_sequence']) != from_sequence or int(calls[-1]['stop_sequence']) != to_sequence: raise ValueError('Unknown ordered stop sequence')
        points = [[float(r[0]), float(r[1])] for r in db.execute('SELECT shape_pt_lon,shape_pt_lat FROM shapes WHERE shape_id=? ORDER BY CAST(shape_pt_sequence AS INTEGER)', (trip['shape_id'],))]
    coordinates = []
    if points and all(s.get('stop_lon') and s.get('stop_lat') for s in (calls[0], calls[-1])):
        def nearest(stop):
            lon, lat = float(stop['stop_lon']), float(stop['stop_lat'])
            distances = [((p[0]-lon)*math.cos(math.radians(lat)))**2+(p[1]-lat)**2 for p in points]
            index = min(range(len(points)), key=distances.__getitem__)
            return index, math.sqrt(distances[index])*111320
        a, ad = nearest(calls[0]); b, bd = nearest(calls[-1])
        if ad <= 250 and bd <= 250 and b > a: coordinates = points[a:b+1]
    return {'coordinates': coordinates, 'stops': calls, 'geometry_status': 'supplied_gtfs_shape' if coordinates else 'unavailable_or_inconsistent'}

@router.get('/geometry')
def geometry(trip_id: str, from_sequence: int = Query(ge=0,le=1000000), to_sequence: int = Query(ge=0,le=1000000)):
    try: return leg_geometry(trip_id, from_sequence, to_sequence)
    except ValueError as e: raise HTTPException(422, str(e))

@router.get('/journeys')
def journeys(request: Request, origin: str, destination: str, when: str | None = None, mode: str = 'depart', max_transfers: int = Query(3, ge=0, le=4), min_transfer: int = Query(120, ge=120, le=3600), rank: str = Query('arrival', pattern='^(arrival|duration|transfers|waiting|walking)$')):
    from .app import provider, PRIVATE, private_access
    private_access(request)
    try:
        date = datetime.fromisoformat(when) if when else datetime.now(IST)
        if date.tzinfo is None: raise ValueError('Supply an explicit timezone offset, e.g. +05:30.')
        result = engine().plan(origin, destination, date, mode, max_transfers, min_transfer, rank)
    except (ValueError, OverflowError) as e: raise HTTPException(422, str(e))
    result['operating_mode'] = 'private' if PRIVATE else 'schedule'
    if provider:
        provider.hydrate()
        predictions = provider.predictions()
        for itinerary in result['itineraries']:
            for leg in itinerary['legs']:
                for prediction in predictions:
                    v = provider.vehicles.get(str(prediction.get('vehicle_id')))
                    if not v or prediction.get('trip_id') != leg['trip_id']: continue
                    from .intelligence.service import service
                    from .intelligence.gps import GPSProcessor
                    source_check = service().matcher.associate(GPSProcessor().process(v), infer=False)
                    if source_check['association_method'] != 'source_confirmed': continue
                    shape = leg_geometry(leg['trip_id'], leg['from_sequence'], leg['to_sequence'])['coordinates']
                    if eligible_prediction(v, prediction, leg, shape):
                        leg['live'] = {'status': 'provider_predicted', 'predicted_arrival': prediction['predicted_at'], 'vehicle': v, 'gps_observed_at': v['timestamp'], 'warning': 'Prediction overlay only; transfers are planned from schedules.'}
    from .api_v1 import enabled
    if enabled():
        from .intelligence.service import _service
        if _service:
            from .intelligence.journeys import attach_experimental
            attach_experimental(result, _service)
    return result
