"""Transport APIs for React web and a future Expo client. No native app computation."""
import os,time
from datetime import datetime,timezone
from fastapi import APIRouter,Request,HTTPException,Query
from .db import connect,IST,departures
from .contracts import Capabilities,IntelligenceStatus,ArrivalsResponse,VehiclesResponse,VehicleResponse,StopsResponse,RoutesResponse,JourneyResponse,SourceStatus,StopDetailResponse,AppConfig,SearchResponse,DeparturesResponse,RouteGeometryResponse,TripResponse,RouteTripsResponse
from .intelligence.evaluation import evaluate

router=APIRouter(prefix='/api/v1',tags=['Platform-independent v1'])
def context():
    from . import app as module
    return module

def enabled():return context().PRIVATE and os.getenv('TRANSITGO_EXPERIMENTAL','0')=='1'
def mode():return 'private' if context().PRIVATE else 'schedule'
def access(request):context().private_access(request)
def history_enabled():
    from .intelligence.service import _service
    return bool(enabled() and _service and _service.history_store.policy.enabled)

@router.get('/capabilities',response_model=Capabilities)
def capabilities():
    return {'mode':mode(),'live_positions':bool(context().PRIVATE),'experimental_intelligence':enabled(),'persistent_history_enabled':history_enabled()}

@router.get('/sources/status',response_model=SourceStatus)
def source_status(request:Request):
    access(request)
    from .planner_api import sources
    p=context().provider if context().PRIVATE else None
    return {'mode':mode(),'sources':sources(),'feed':{'last_success':p.last_success if p else None,'healthy':bool(p and p.healthy()),'freshness':p.distribution() if p else {},'circuit_state':p.circuit_state if p else 'disabled'},'permission_requirements':['Written live display/derived ETA/retention/redistribution rights remain unresolved.','Persistent collection disabled unless an explicit scoped retention permission record is configured.','Official TGSRTC/Mappls require operator fleet authorisation.']}

@router.get('/intelligence/status',response_model=IntelligenceStatus)
def intelligence_status(request:Request):
    access(request)
    from .intelligence.service import _service
    summary=_service.summary if enabled() and _service else {'records':0,'associations':{},'experimental_predictions':0,'independently_validated_predictions':0,'history_collection_enabled':False}
    return {'mode':mode(),'enabled':enabled(),'summary':summary,'validation':evaluate([]),'limitations':['Heuristic scores are uncalibrated.','No independently observed arrival ground truth has been collected.','Inferred assignments and TransitGo estimates are excluded from public recommendations.','A schedule is not a live arrival prediction.']}

@router.get('/stops',response_model=StopsResponse)
def stops(q:str=Query('',max_length=80),bbox:str|None=Query(None,max_length=100),cursor:int=Query(0,ge=0,le=100000),limit:int=Query(200,ge=1,le=200)):
    bounds=parse_bbox(bbox)
    if bounds:
        with connect() as db:
            west,south,east,north=bounds
            items=[dict(r) for r in db.execute('SELECT * FROM stops WHERE CAST(stop_lat AS REAL) BETWEEN ? AND ? AND CAST(stop_lon AS REAL) BETWEEN ? AND ? ORDER BY stop_id LIMIT ? OFFSET ?',(south,north,west,east,limit+1,cursor))]
        return {'mode':mode(),'stops':items[:limit],'next_cursor':cursor+limit if len(items)>limit else None,'truncated':len(items)>limit}
    from .planner_api import autocomplete
    return {'mode':mode(),'stops':autocomplete(q),'next_cursor':None,'truncated':False}

@router.get('/stops/nearby',response_model=StopsResponse)
def nearby_stops(lat:float=Query(ge=-90,le=90),lon:float=Query(ge=-180,le=180)):
    with connect() as db:items=context().nearby(lat,lon,db)
    return {'mode':mode(),'stops':items}

@router.get('/stops/{stop_id}',response_model=StopDetailResponse)
def stop_detail(stop_id:str):
    from .planner_api import stop
    return {'mode':mode(),'stop':stop(stop_id)}

@router.get('/journeys/geometry')
def journey_geometry(trip_id:str,from_sequence:int=Query(ge=0,le=1000000),to_sequence:int=Query(ge=0,le=1000000)):
    from .planner_api import geometry
    return {'api_version':'1','mode':mode(),**geometry(trip_id,from_sequence,to_sequence)}

@router.get('/routes',response_model=RoutesResponse)
def routes(q:str=Query('',max_length=80),cursor:int=Query(0,ge=0,le=100000),limit:int=Query(30,ge=1,le=50)):
    with connect() as db:
        rows=[dict(r) for r in db.execute('SELECT * FROM routes WHERE route_short_name LIKE ? OR route_long_name LIKE ? ORDER BY route_id LIMIT ? OFFSET ?',('%'+q+'%','%'+q+'%',limit+1,cursor))]
    return {'mode':mode(),'routes':rows[:limit],'next_cursor':cursor+limit if len(rows)>limit else None}

@router.get('/routes/{route_id}')
def route_detail(route_id:str,include_geometry:bool=False,include_trips:bool=True):
    with connect() as db:
        r=db.execute('SELECT * FROM routes WHERE route_id=?',(route_id,)).fetchone()
        if not r:raise HTTPException(404,'Unknown route')
        trips=[dict(t) for t in db.execute('SELECT * FROM trips WHERE route_id=? ORDER BY trip_id LIMIT 60',(route_id,))] if include_trips or include_geometry else []
        return {'api_version':'1','mode':mode(),'route':dict(r),'trips':trips,'journey':context().trip(trips[0]['trip_id'],db) if include_geometry and trips else None}

@router.get('/journeys',response_model=JourneyResponse)
def journeys(request:Request,origin:str,destination:str,when:str|None=None,mode:str='depart',max_transfers:int=Query(3,ge=0,le=4),min_transfer:int=Query(120,ge=120,le=3600),rank:str=Query('arrival',pattern='^(arrival|duration|transfers|waiting|walking)$')):
    from .planner_api import journeys as legacy
    result=legacy(request,origin,destination,when,mode,max_transfers,min_transfer,rank)
    # v1 absolute times are UTC; service_date remains the IST GTFS operating day.
    def utc(value):return datetime.fromisoformat(value).astimezone(timezone.utc).isoformat().replace('+00:00','Z')
    result['requested_at']=utc(result['requested_at'])
    for itinerary in result['itineraries']:
        for field in ('departure','arrival'):itinerary[field]=utc(itinerary[field])
        for leg in itinerary['legs']:
            for field in ('departure','arrival'):leg[field]=utc(leg[field])
    return {**result,'api_version':'1','routing_mode':result['mode'],'mode':'private' if context().PRIVATE else 'schedule'}

@router.get('/vehicles',response_model=VehiclesResponse)
def vehicles(request:Request,cursor:int=Query(0,ge=0,le=100000),limit:int=Query(500,ge=1,le=1000),categories:str=Query('LIVE',max_length=70),bbox:str|None=Query(None,max_length=100),q:str=Query('',max_length=80)):
    access(request);bounds=parse_bbox(bbox)
    allowed={'LIVE','DELAYED','STALE','LAST KNOWN','UNKNOWN'}
    if not set(categories.split(',')).issubset(allowed):raise HTTPException(422,'Invalid categories')
    p=context().provider if context().PRIVATE else None
    if not p:return {'mode':mode(),'vehicles':[]}
    from .providers import freshness
    p.hydrate();items=[]
    for v in p.vehicles.values():
        label,age=freshness(v['timestamp'])
        if bounds and (v['lat'] is None or v['lon'] is None or not bounds[0]<=v['lon']<=bounds[2] or not bounds[1]<=v['lat']<=bounds[3]):continue
        if q and q.casefold() not in f"{v.get('registration','')} {v.get('route_id','')}".casefold():continue
        if v['lat'] is not None and v['lon'] is not None and label in categories.split(',') and (label!='LIVE' or p.healthy()):items.append({**v,'freshness':label,'age':age})
    return {'mode':mode(),'vehicles':items[cursor:cursor+limit],'next_cursor':cursor+limit if len(items)>cursor+limit else None}

@router.get('/vehicles/{vehicle_id}',response_model=VehicleResponse)
def vehicle_detail(request:Request,vehicle_id:str):
    access(request);p=context().provider if context().PRIVATE else None
    if not p:raise HTTPException(404,'Live positions unavailable in schedule mode')
    p.hydrate();v=p.vehicles.get(vehicle_id)
    if not v:raise HTTPException(404,'Vehicle unavailable')
    from .intelligence.service import _service
    from .providers import freshness
    label,age=freshness(v['timestamp'])
    return {'mode':mode(),'vehicle':{**v,'freshness':label,'age':age},'analysis':_service.vehicle(vehicle_id) if enabled() and _service else None}

@router.get('/stops/{stop_id}/arrivals',response_model=ArrivalsResponse)
def arrivals(request:Request,stop_id:str,limit:int=Query(12,ge=1,le=30)):
    access(request);p=context().provider if context().PRIVATE else None;now=time.time();items=[]
    from .intelligence.service import _service
    from .intelligence.gps import GPSProcessor
    from .planner_api import eligible_prediction
    predictions=p.predictions() if p else []
    with connect() as db:
        if not db.execute('SELECT 1 FROM stops WHERE stop_id=?',(stop_id,)).fetchone():raise HTTPException(404,'Unknown stop')
        for row in departures(db,stop_id)[:limit]:
            midnight=datetime.combine(datetime.strptime(row['service_date'],'%Y%m%d').date(),datetime.min.time(),IST).timestamp()
            item={'trip_id':row['trip_id'],'route_id':row['route_id'],'route':row.get('route_short_name') or row['route_id'],'stop_id':stop_id,'stop_sequence':row['stop_sequence'],'service_date':row['service_date'],'scheduled_arrival':int(midnight+(row['arrival_secs'] if row['arrival_secs'] is not None else row['departure_secs'])),'scheduled_departure':int(midnight+row['departure_secs']),'provider_prediction':None,'transitgo_estimate':None}
            for prediction in predictions:
                if prediction.get('trip_id')!=row['trip_id'] or prediction.get('service_date')!=row['service_date'] or prediction.get('stopId')!=stop_id or str(prediction.get('stopSequence'))!=str(row['stop_sequence']):continue
                v=p.vehicles.get(str(prediction.get('vehicle_id')))
                if not v:continue
                from .intelligence.service import service
                match=service().matcher
                observed=GPSProcessor().process(v,now);a=match.associate(observed,infer=False)
                if a['association_method']!='source_confirmed':continue
                trip=match.trip(v['trip_id']);shape=match.geometry.shape(trip['shape_id'])[:,:2].tolist()
                leg={'trip_id':row['trip_id'],'route_id':row['route_id'],'service_date':row['service_date'],'from_sequence':int(trip['stops'][0]['stop_sequence']),'to_sequence':int(row['stop_sequence']),'to':{'stop_id':stop_id},'arrival':datetime.fromtimestamp(item['scheduled_arrival'],IST).isoformat()}
                if eligible_prediction(v,prediction,leg,shape,now):item['provider_prediction']={'classification':'provider_predicted','prediction_id':f"provider:{v['id']}:{row['trip_id']}:{row['service_date']}:{row['stop_sequence']}:{v['timestamp']}",'predicted_arrival':int(prediction['predicted_at']),'generated_at':int(now),'source_gps_timestamp':v['timestamp'],'method':'provider_trip_update','vehicle_id':v['id'],'route_id':row['route_id'],'trip_id':row['trip_id'],'service_date':row['service_date'],'stop_id':stop_id,'stop_sequence':row['stop_sequence'],'eligibility':'provider','reason':'Fresh source fix with exact dated trip/call and geometry checks.','independently_validated':False,'uncertainty_range':None,'data_quality':[]}
            if enabled() and _service:
                estimate=next((x for x in _service.arrivals(stop_id) if x['trip_id']==row['trip_id'] and x['service_date']==row['service_date'] and str(x['stop_sequence'])==row['stop_sequence']),None)
                item['transitgo_estimate']=estimate
            items.append(item)
    return {'mode':mode(),'stop_id':stop_id,'arrivals':items,'limitations':['Scheduled arrivals are timetable estimates, not live positions.','TransitGo estimates remain experimental; uncertainty is not calibrated.','No passenger location history is collected.']}


def parse_bbox(value):
    if value is None:return None
    import math
    try:
        west,south,east,north=map(float,value.split(','))
        if not all(math.isfinite(x) for x in (west,south,east,north)) or not -180<=west<east<=180 or not -90<=south<north<=90:raise ValueError()
        return west,south,east,north
    except (TypeError,ValueError):raise HTTPException(422,'Invalid viewport')

@router.get('/config',response_model=AppConfig)
def app_config():
    from .providers import THRESHOLDS
    return {'mode':mode(),'timezone':'Asia/Kolkata','scope':'TGSRTC buses only','freshness_thresholds_seconds':THRESHOLDS,'polling':{'minimum_seconds':30,'background_polling':False},'limits':{'vehicles_per_page':1000,'routes_per_page':50,'max_transfers':4},'experimental_passenger_predictions':False,'map':{'raster_url':os.getenv('TRANSITGO_RASTER_TILES','https://tile.openstreetmap.org/{z}/{x}/{y}.png'),'attribution':'© OpenStreetMap contributors','production_tiles_configured':os.getenv('TRANSITGO_PRODUCTION_TILES','0')=='1'}}

@router.get('/search',response_model=SearchResponse)
def search_all(request:Request,q:str=Query('',max_length=80),kind:str=Query('all',pattern='^(all|routes|stops|vehicles)$'),cursor:int=Query(0,ge=0,le=100000),limit:int=Query(25,ge=1,le=50)):
    # Search returns static stops/routes plus explicitly authorised vehicle identifiers.
    items=[]
    if kind in ('all','stops'):
        from .planner_api import autocomplete
        items.extend({**s,'kind':'stop','id':s['stop_id'],'name':s['stop_name']} for s in autocomplete(q))
    if kind in ('all','routes'):
        with connect() as db:
            escaped=q.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')
            items.extend({**dict(r),'kind':'route','id':r['route_id'],'name':r['route_short_name'] or r['route_id']} for r in db.execute("SELECT * FROM routes WHERE route_short_name LIKE ? ESCAPE '\\' OR route_long_name LIKE ? ESCAPE '\\' ORDER BY route_id LIMIT 200",('%'+escaped+'%','%'+escaped+'%')))
    if kind=='vehicles':
        access(request)
        p=context().provider if context().PRIVATE else None
        if p:items.extend({'kind':'vehicle','id':v['id'],'name':v.get('registration') or v['id']} for v in p.vehicles.values() if q.casefold() in str(v.get('registration') or '').casefold())
    return {'mode':mode(),'items':items[cursor:cursor+limit],'next_cursor':cursor+limit if len(items)>cursor+limit else None,'truncated':len(items)>=200}

@router.get('/stops/{stop_id}/departures',response_model=DeparturesResponse)
def scheduled_departures(stop_id:str,when:str|None=Query(None,max_length=40),limit:int=Query(20,ge=1,le=50)):
    try:
        date=datetime.fromisoformat(when) if when else datetime.now(IST)
        if date.tzinfo is None:raise ValueError()
    except (ValueError,OverflowError):raise HTTPException(422,'Explicit date offset required')
    with connect() as db:
        if not db.execute('SELECT 1 FROM stops WHERE stop_id=?',(stop_id,)).fetchone():raise HTTPException(404,'Unknown stop')
        data=departures(db,stop_id,date)[:limit]
    return {'mode':mode(),'stop_id':stop_id,'departures':[{'trip_id':r['trip_id'],'route_id':r['route_id'],'route':r.get('route_short_name') or r['route_id'],'service_date':r['service_date'],'stop_sequence':str(r['stop_sequence']),'scheduled_departure':int(datetime.fromisoformat(r['scheduled_at']).timestamp()),'classification':'scheduled'} for r in data]}

@router.get('/routes/{route_id}/geometry',response_model=RouteGeometryResponse)
def route_geometry(route_id:str,trip_id:str=Query(max_length=100),from_sequence:int=Query(ge=0,le=1000000),to_sequence:int=Query(ge=0,le=1000000)):
    with connect() as db:
        if not db.execute('SELECT 1 FROM trips WHERE trip_id=? AND route_id=?',(trip_id,route_id)).fetchone():raise HTTPException(404,'Unknown route trip')
    return {'api_version':'1','mode':mode(),'route_id':route_id,'trip_id':trip_id,**journey_geometry(trip_id,from_sequence,to_sequence)}


@router.get('/trips/{trip_id}',response_model=TripResponse)
def trip_detail(trip_id:str,include_geometry:bool=False,cursor:int=Query(0,ge=0,le=10000),limit:int=Query(200,ge=1,le=500)):
    with connect() as db:
        trip=db.execute('SELECT * FROM trips WHERE trip_id=?',(trip_id,)).fetchone()
        if not trip:raise HTTPException(404,'Unknown trip')
        calls=[dict(r) for r in db.execute('SELECT s.*,st.stop_sequence,st.arrival_time,st.departure_time FROM stop_times st JOIN stops s USING(stop_id) WHERE trip_id=? ORDER BY CAST(stop_sequence AS INTEGER) LIMIT ? OFFSET ?',(trip_id,limit+1,cursor))]
        points=[]
        if include_geometry:
            points=[[float(r[0]),float(r[1])] for r in db.execute('SELECT shape_pt_lon,shape_pt_lat FROM shapes WHERE shape_id=? ORDER BY CAST(shape_pt_sequence AS INTEGER)',(trip['shape_id'],))]
    return {'mode':mode(),'trip':dict(trip),'stops':calls[:limit],'coordinates':points,'next_cursor':cursor+limit if len(calls)>limit else None}

@router.get('/routes/{route_id}/trips',response_model=RouteTripsResponse)
def route_trips(route_id:str,cursor:int=Query(0,ge=0,le=100000),limit:int=Query(30,ge=1,le=60)):
    with connect() as db:
        if not db.execute('SELECT 1 FROM routes WHERE route_id=?',(route_id,)).fetchone():raise HTTPException(404,'Unknown route')
        rows=[dict(r) for r in db.execute('SELECT * FROM trips WHERE route_id=? ORDER BY trip_id LIMIT ? OFFSET ?',(route_id,limit+1,cursor))]
    return {'mode':mode(),'route_id':route_id,'trips':rows[:limit],'next_cursor':cursor+limit if len(rows)>limit else None}
