"""Synthetic security/contract fixtures; no real bus observations or accuracy claims."""
import asyncio,json,sqlite3,time
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from backend.app import app
from backend.security import Budget,Hardening


def test_budget_is_bounded_expires_and_restricts_routing():
    clock=[1.0];b=Budget(3,1,capacity=2,clock=lambda:clock[0])
    assert b.allow('fixture',True)[0]
    assert not b.allow('fixture',True)[0]
    b.allow('a');b.allow('b');assert len(b.clients)==2
    clock[0]=61;assert b.allow('fixture',True)[0]


def test_rate_limits_do_not_trust_forwarded_headers():
    fixture=FastAPI()
    @fixture.get('/api/check')
    def endpoint():return {'ok':True}
    guard=Hardening(fixture);guard.budget=Budget(2)
    with TestClient(guard) as c:
        assert c.get('/api/check').status_code==200
        assert c.get('/api/check',headers={'X-Forwarded-For':'different'}).status_code==200
        r=c.get('/api/check');assert r.status_code==429
        assert r.headers['retry-after'] and r.headers['cache-control']=='no-store'
        assert r.json()['error']['code']=='rate_limited'


def test_input_errors_safe_headers_and_version():
    with TestClient(app) as c:
        r=c.get('/api/v1/stops/nearby?lat=nan&lon=78')
        assert r.status_code==422 and 'nan' not in r.text
        assert r.json()['error']['code']=='invalid_input' and r.headers['x-request-id']
        assert c.get('/api/v1/vehicles?bbox=78,18,77,17').status_code==422
        assert c.get('/api/v1/routes?cursor=100001').status_code==422
        assert c.get('/api/v1/capabilities',headers={'X-TransitGo-API-Version':'2'}).status_code==400
        assert c.get('/api/v1/no-such-api').status_code==404
        assert c.get('/api/v1/stops/nearby?lat=17&lon=78').headers['cache-control']=='no-store'
        r=c.get('/api/v1/routes?limit=1')
        assert r.headers['cache-control']=='public, max-age=60'
        assert r.headers['x-content-type-options']=='nosniff'
        assert "object-src 'none'" in r.headers['content-security-policy']
        assert 'access-control-allow-origin' not in r.headers


def test_versioned_mobile_static_endpoints():
    with TestClient(app) as c:
        for path,key in [('/api/v1/search?q=272&limit=2','items'),('/api/v1/config','polling'),('/api/v1/stops/NUmq3A4e/departures?when=2026-11-26T08:00:00%2B05:30','departures')]:
            r=c.get(path);assert r.status_code==200,r.text
            x=r.json();assert x['api_version']=='1' and x['mode']=='schedule' and key in x
        assert c.get('/api/v1/search?q=%27%20OR%201%3D1--').json()['items']==[]
        assert c.get('/api/v1/stops/NUmq3A4e/departures?when=2026-11-26T08:00:00').status_code==422
        j=c.get('/api/v1/journeys',params={'origin':'NUmq3A4e','destination':'5dtFSqm8','when':'2026-11-26T09:00:00+05:30','mode':'arrive'}).json()
        assert j['requested_at'].endswith('Z') and j['itineraries'][0]['arrival'].endswith('Z')
        assert c.get('/health/live').status_code==200 and c.get('/health/ready').status_code==200
        assert c.get('/api/v1/routes/missing/geometry?trip_id=missing&from_sequence=1&to_sequence=2').status_code==404


def test_public_denies_inconsistent_mode_retained_private_state(monkeypatch):
    import backend.app as module
    monkeypatch.setattr(module,'PRIVATE',False)
    monkeypatch.setattr(module,'provider',object())
    with TestClient(app) as c:
        for path in ['/api/vehicles','/api/vehicles/secret','/api/local/vehicles','/api/status','/api/v1/vehicles','/api/v1/vehicles/secret','/api/v1/intelligence/status','/api/v1/stops/NUmq3A4e/arrivals','/api/planner/journeys?origin=A&destination=B']:
            r=c.get(path);assert r.status_code==503 and r.headers['cache-control']=='no-store'
            assert 'secret' not in r.text
        assert not c.get('/api/v1/capabilities').json()['live_positions']


def test_managed_database_connection_closes_on_context_exit():
    from backend.db import connect
    with connect() as db:assert db.execute('SELECT 1').fetchone()[0]==1
    with pytest.raises(sqlite3.ProgrammingError):db.execute('SELECT 1')


def test_live_surfaces_protected_and_cannot_be_cached(monkeypatch):
    import backend.app as module
    monkeypatch.setattr(module,'PRIVATE',True);monkeypatch.setattr(module,'TOKEN','synthetic-test-only-token')
    with TestClient(app) as c:
        for path in ['/api/vehicles','/api/vehicles/test','/api/status','/api/local/vehicles','/api/v1/vehicles','/api/v1/sources/status','/api/v1/intelligence/status','/api/v1/stops/NUmq3A4e/arrivals','/api/v1/journeys?origin=A&destination=B']:
            r=c.get(path);assert r.status_code==401 and r.headers['cache-control']=='no-store'
        x=c.get('/api/v1/vehicles',headers={'X-Pilot-Token':'synthetic-test-only-token'})
        assert x.status_code==200 and x.headers['cache-control']=='no-store'


def test_compression_and_mobile_payload_bound():
    with TestClient(app) as c:
        r=c.get('/api/v1/routes?limit=50',headers={'Accept-Encoding':'gzip'})
        assert r.headers['content-encoding']=='gzip'
        assert len(r.content)<30000 and len(r.json()['routes'])==50
        assert len(c.get('/api/v1/config').content)<2500


def test_internal_errors_do_not_expose_exception_payload():
    fixture=FastAPI()
    @fixture.get('/api/fixture')
    def endpoint():raise ValueError('synthetic-sensitive-token-and-location')
    with TestClient(Hardening(fixture),raise_server_exceptions=False) as c:
        r=c.get('/api/fixture');assert r.status_code==500
        assert 'synthetic-sensitive' not in r.text
