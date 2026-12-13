"""Synthetic correctness fixtures, deliberately separate from actual GTFS evidence."""
import sqlite3
from datetime import datetime
import numpy as np
import pytest
from backend.routing import Router, INF
from backend.db import IST
from backend.planner_api import eligible_prediction

@pytest.fixture
def router(tmp_path):
    path = tmp_path/'fixture.sqlite'
    db = sqlite3.connect(path)
    db.executescript('''
    CREATE TABLE metadata(key,value); INSERT INTO metadata VALUES('sha256','synthetic-fixture-v1');
    CREATE TABLE stops(stop_id,stop_name,stop_lat,stop_lon);
    INSERT INTO stops VALUES('A','A','17','78'),('B','B','17.01','78'),('C','C','',''),('D','D','17.03','78'),('X','Nearby different platform','17.01001','78');
    CREATE TABLE routes(route_id,route_short_name,route_long_name); INSERT INTO routes VALUES('r','TEST','Synthetic');
    CREATE TABLE trips(trip_id,route_id,service_id,direction_id,trip_headsign,trip_short_name,shape_id);
    CREATE TABLE stop_times(trip_id,stop_id,stop_sequence,arrival_secs,departure_secs);
    CREATE TABLE calendar(service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday);
    INSERT INTO calendar VALUES('s','20260101','20310101','1','1','1','1','1','1','1');
    CREATE TABLE calendar_dates(service_id,date,exception_type);
    ''')
    def trip(tid, calls, service='s'):
        db.execute('INSERT INTO trips VALUES(?,\'r\',?,\'0\',\'Synthetic\',\'\',\'\')', (tid,service))
        db.executemany('INSERT INTO stop_times VALUES(?,?,?,?,?)', [(tid,s,i+1,t,t) for i,(s,t) in enumerate(calls)])
    trip('slow',[('A',28800),('B',30000),('D',32400)])
    trip('fast',[('A',29100),('B',29700)])  # Overtakes slow; same route ID.
    trip('bad-transfer',[('B',29760),('D',30300)])
    trip('good-transfer',[('B',29820),('C',30120)])
    trip('third',[('C',30240),('D',30600)])
    trip('different-platform',[('X',29820),('D',30000)])
    trip('night',[('A',90900),('D',92700)])
    trip('reverse',[('D',36000),('A',37800)])
    trip('added',[('A',28800),('D',28900)], 'exception')
    db.commit(); db.close()
    return Router(path, tmp_path/'index')

def when(hour=8,minute=0,day=26): return datetime(2026,11,day,hour,minute,tzinfo=IST)

def test_overtaking_earliest_multiple_transfer_and_durations(router):
    x=router.plan('A','D',when())
    j=x['itineraries'][0]
    assert [l['trip_id'] for l in j['legs']]==['fast','good-transfer','third']
    assert j['arrival'].endswith('08:30:00+05:30')
    assert j['transfers']==2 and j['transfer_wait_seconds']==240
    assert j['duration_seconds']==j['in_vehicle_seconds']+j['transfer_wait_seconds']
    assert j['initial_wait_seconds']==300 and j['walking_seconds'] is None

def test_invalid_transfer_and_nearby_platform_rejected(router):
    for j in router.plan('A','D',when())['itineraries']:
        assert not {'bad-transfer','different-platform'} & {l['trip_id'] for l in j['legs']}
        for a,b in zip(j['legs'],j['legs'][1:]):
            assert a['to']['stop_id']==b['from']['stop_id']
            assert (datetime.fromisoformat(b['departure'])-datetime.fromisoformat(a['arrival'])).total_seconds()>=120

def test_direct_bound_and_direction(router):
    j=router.plan('A','D',when(),max_transfers=0)['itineraries'][0]
    assert j['legs'][0]['trip_id']=='slow'
    assert router.plan('D','A',when(9))['itineraries'][0]['legs'][0]['trip_id']=='reverse'
    assert router.plan('B','X',when())['itineraries']==[]

def test_arrive_by(router):
    j=router.plan('A','D',when(8,35),mode='arrive')['itineraries'][0]
    assert j['departure'].endswith('08:05:00+05:30')
    assert datetime.fromisoformat(j['arrival'])<=when(8,35)
    assert [l['trip_id'] for l in j['legs']]==['fast','good-transfer','third']

def test_overnight_calendar_exceptions(router):
    j=router.plan('A','D',when(0,30))['itineraries'][0]
    assert j['legs'][0]['trip_id']=='night' and j['legs'][0]['service_date']=='20261125'
    with sqlite3.connect(router.database) as db:
        db.execute("INSERT INTO calendar_dates VALUES('s','20261125','2')")
        db.execute("INSERT INTO calendar_dates VALUES('exception','20261126','1')")
    router.window=None;router.cache.clear()
    j=router.plan('A','D',when())['itineraries'][0]
    assert j['legs'][0]['trip_id']=='added'
    result=router.plan('A','D',when(0,30))
    assert all(l['service_date']!='20261125' for j in result['itineraries'] for l in j['legs'])

def test_missing_coordinates_cache_validation(router):
    assert router.plan('A','C',when())['itineraries']
    assert router.plan('A','C',when())['metrics']['cache_hit']
    for a,b in [('fake','A'),('A','A')]:
        with pytest.raises(ValueError):router.plan(a,b,when())

def test_prediction_guards():
    v={'id':'v','timestamp':1000,'trip_id':'t','route_id':'r','service_date':'20261126','lon':78.,'lat':17.}
    leg={'trip_id':'t','route_id':'r','service_date':'20261126','from_sequence':1,'to_sequence':2,'to':{'stop_id':'B'},'arrival':datetime.fromtimestamp(1100,IST).isoformat()}
    p={'vehicle_id':'v','trip_id':'t','service_date':'20261126','stopId':'B','stopSequence':2,'predicted_at':1100}
    shape=[[78,17],[78.01,17.01]]
    assert eligible_prediction(v,p,leg,shape,1000)
    for change in [{'timestamp':800},{'route_id':'wrong'},{'service_date':'20261125'},{'lat':17.4},{'timestamp':None}]:
        assert not eligible_prediction({**v,**change},p,leg,shape,1000)
    assert not eligible_prediction(v,{**p,'stopId':'A'},leg,shape,1000)
    assert not eligible_prediction(v,{**p,'stopSequence':9},leg,shape,1000)
    assert not eligible_prediction(v,p,leg,[],1000)
    assert not eligible_prediction({**v,'bearing':225,'speed':8},p,leg,shape,1000)
    assert eligible_prediction({**v,'bearing':45,'speed':8},p,leg,shape,1000)

def test_arrive_by_previous_service_day(router):
    j=router.plan('A','D',when(2),mode='arrive')['itineraries'][0]
    assert j['legs'][0]['trip_id']=='night'
    assert j['legs'][0]['service_date']=='20261125'

def test_planner_api_public_and_invalid_requests():
    from fastapi.testclient import TestClient
    from backend.app import app
    with TestClient(app) as client:
        names=client.get('/api/planner/stops?q=HITEC%20City').json()
        assert names and names[0]['stop_name'].lower().startswith('hitech')
        assert client.get('/api/planner/stop?stop_id=invalid').status_code==404
        assert client.get('/api/planner/sources').json()['metro']['available'] is False
        assert client.get('/api/planner/journeys?origin=bad&destination=bad').status_code==422
        assert client.get('/api/planner/journeys?origin=A&destination=B&when=2026-11-26T08:00').status_code==422
        x=client.get('/api/planner/journeys',params={'origin':'0JxeENcx','destination':'8A7oqeuK','when':'2026-11-26T08:00:00+05:30'}).json()
        assert x['operating_mode']=='schedule' and x['itineraries']
        assert all(l['live']['status']=='unavailable' for j in x['itineraries'] for l in j['legs'])

def test_round_scan_matches_independent_enumeration():
    """Small random synthetic networks, compared with exhaustive bounded trip boarding."""
    import random
    import heapq
    for seed in range(40):
        rng=random.Random(seed);trips=[];edges=[]
        for run in range(12):
            stops=rng.sample(range(6),4);start=rng.randrange(0,12)*300
            calls=[(s,start+i*300+rng.randrange(0,100)) for i,s in enumerate(stops)]
            trips.append(calls)
            for seq,((a,dep),(b,arr)) in enumerate(zip(calls,calls[1:])):
                edges.append([dep,arr,run,a,b,seq+1,seq+2])
        data=np.array(edges,dtype=np.int32)
        def oracle(reverse):
            initial=6000 if reverse else 0
            labels={(0,5 if reverse else 0):initial};queue=[((-initial if reverse else initial),0,5 if reverse else 0)]
            while queue:
                value,k,stop=heapq.heappop(queue);value=-value if reverse else value
                if labels[k,stop]!=value or k==3:continue
                for calls in trips:
                    for i,(s,t) in enumerate(calls):
                        if s!=stop:continue
                        if reverse:
                            if t+(120 if k else 0)>value:continue
                            destinations=calls[:i]
                        else:
                            if t<value+(120 if k else 0):continue
                            destinations=calls[i+1:]
                        for dest,arrival in destinations:
                            previous=labels.get((k+1,dest),-INF if reverse else INF)
                            if (arrival>previous if reverse else arrival<previous):
                                labels[k+1,dest]=arrival;heapq.heappush(queue,(-arrival if reverse else arrival,k+1,dest))
            values=[v for (k,s),v in labels.items() if k and s==(0 if reverse else 5)]
            return (max(values) if reverse else min(values)) if values else None
        for reverse in [False,True]:
            paths,_=Router.scan(data,len(trips),6,0,5,0,6000,3,120,reverse)
            actual=(max(p[0][5] for p in paths) if reverse else min(p[-1][6] for p in paths)) if paths else None
            assert actual==oracle(reverse),(seed,reverse,actual,oracle(reverse))
