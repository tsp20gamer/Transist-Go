"""Real imported static GTFS integration. Not live GPS or passenger validation."""
from fastapi.testclient import TestClient
from backend.app import app
from backend.db import connect

def test_native_viewport_stops_are_bounded_and_paginated():
    with TestClient(app) as c:
        x=c.get('/api/v1/stops',params={'bbox':'78.3,17.25,78.65,17.6','limit':2}).json()
        assert x['api_version']=='1' and x['mode']=='schedule'
        assert len(x['stops'])==2 and x['next_cursor']==2 and x['truncated']
        y=c.get('/api/v1/stops',params={'bbox':'78.3,17.25,78.65,17.6','limit':2,'cursor':2}).json()
        assert not {s['stop_id'] for s in x['stops']}&{s['stop_id'] for s in y['stops']}
        for s in x['stops']+y['stops']:
            assert 78.3<=float(s['stop_lon'])<=78.65 and 17.25<=float(s['stop_lat'])<=17.6
        assert c.get('/api/v1/stops?bbox=nan,17,78,18').status_code==422

def test_native_trip_sequence_matches_actual_gtfs_records():
    with connect() as db:
        t=db.execute('SELECT trip_id FROM trips WHERE route_id=? LIMIT 1',('pF00uTK6',)).fetchone()[0]
        expected=[r[0] for r in db.execute('SELECT stop_id FROM stop_times WHERE trip_id=? ORDER BY CAST(stop_sequence AS INTEGER)',(t,))]
    with TestClient(app) as c:
        x=c.get('/api/v1/trips/'+t,params={'limit':2}).json()
        assert x['trip']['trip_id']==t and x['coordinates']==[]
        assert [s['stop_id'] for s in x['stops']]==expected[:2]
        assert x['next_cursor']==2
        y=c.get('/api/v1/trips/'+t,params={'cursor':2,'limit':500}).json()
        assert [s['stop_id'] for s in y['stops']]==expected[2:]
        assert c.get('/api/v1/trips/missing').status_code==404
        assert c.get('/api/v1/trips/'+t+'?limit=501').status_code==422

def test_native_static_extensions_cannot_expose_private_positions():
    with TestClient(app) as c:
        for path in ['/api/v1/vehicles','/api/v1/stops/NUmq3A4e/arrivals']:
            x=c.get(path).json();assert x['mode']=='schedule'
            assert not x.get('vehicles')
            assert all(not a.get('provider_prediction') and not a.get('transitgo_estimate') for a in x.get('arrivals',[]))

def test_route_trip_pagination_uses_real_ids_and_lightweight_metadata():
    with TestClient(app) as c:
        r=c.get('/api/v1/routes/pF00uTK6?include_trips=false').json()
        assert r['trips']==[] and r['route']['route_id']=='pF00uTK6'
        first=c.get('/api/v1/routes/pF00uTK6/trips?limit=1').json()
        second=c.get('/api/v1/routes/pF00uTK6/trips?limit=1&cursor=1').json()
        assert first['next_cursor']==1 and first['trips'][0]['trip_id']!=second['trips'][0]['trip_id']
        assert c.get('/api/v1/routes/missing/trips').status_code==404
