import asyncio
import time
from datetime import datetime
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from backend.db import IST, active_services, connect, departures, seconds
from backend.providers import ReclaimProvider, StaticGTFSProvider, freshness, parse_vehicles, timestamp
from backend.app import app


def feed(records):
    return {"header":{"gtfsRealtimeVersion":"2.0","incrementality":"FULL_DATASET","timestamp":"1000"},"entity":records}


def test_timestamp():
    assert timestamp("1795624897") == 1795624897
    for v in [None, True, "NaN", "bad", -1, 1.5]:
        assert timestamp(v) is None


def test_categories():
    for age, expected in [(0,"LIVE"),(90,"LIVE"),(91,"DELAYED"),(300,"DELAYED"),(301,"STALE"),(900,"STALE"),(901,"LAST KNOWN")]:
        assert freshness(2000-age,2000)[0] == expected
    assert freshness(None,2000)[0] == "UNKNOWN"
    assert freshness(2001,2000)[0] == "UNKNOWN"


def test_missing_and_duplicates():
    data=feed([{"id":"a","vehicle":{"timestamp":"900"}},
               {"id":"a","vehicle":{"timestamp":"950","position":{"latitude":17,"longitude":78,"speed":0}}},
               {"id":"a","vehicle":{"timestamp":"850"}}])
    records=parse_vehicles(data)
    assert len(records)==1
    assert records["a"]["timestamp"]==950
    assert records["a"]["speed"]==0
    assert records["a"]["registration"] is None
    assert records["a"]["bearing"] is None


def test_invalid_feed():
    import pytest
    for payload in [{}, {"header":{"gtfsRealtimeVersion":"2.0","incrementality":"DIFFERENTIAL","timestamp":"1000"},"entity":[]}]:
        with pytest.raises(ValueError):
            parse_vehicles(payload)


def test_actual_static_match_and_mismatch():
    with connect() as db:
        trip=dict(db.execute("SELECT * FROM trips LIMIT 1").fetchone())
        provider=StaticGTFSProvider(db)
        assert provider.match(trip)
        assert provider.match({**trip,"route_id":"invalid"}) is None


def test_schedule_search_nearby_and_route():
    with TestClient(app) as client:
        status=client.get("/api/status").json()
        assert status["mode"]=="schedule"
        assert status["routes"]==7881
        assert client.get("/api/vehicles").json()==[]
        results=client.get("/api/search",params={"q":"Secunderabad","kind":"stops"}).json()
        assert results and all("Secunderabad" in r["name"] for r in results)
        nearby=client.get("/api/stops/nearby").json()
        assert nearby
        assert [r["distance_m"] for r in nearby]==sorted(r["distance_m"] for r in nearby)
        route=client.get("/api/search?kind=routes").json()[0]
        detail=client.get("/api/routes/"+route["id"])
        assert detail.status_code==200
        assert detail.json()["journey"]["stops"]
        assert client.get("/api/stops/"+results[0]["id"]+"/departures").status_code==200


def test_overnight_and_exception():
    import sqlite3
    assert seconds("25:15:00")==90900
    db=sqlite3.connect(":memory:")
    db.row_factory=sqlite3.Row
    db.executescript("""
    CREATE TABLE calendar(service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday);
    INSERT INTO calendar VALUES('s','20260101','20310101','1','1','1','1','1','1','1');
    CREATE TABLE calendar_dates(service_id,date,exception_type);
    CREATE TABLE routes(route_id,route_short_name,route_long_name);
    INSERT INTO routes VALUES('r','Test','Test');
    CREATE TABLE trips(trip_id,route_id,service_id,trip_headsign);
    INSERT INTO trips VALUES('t','r','s','Destination');
    CREATE TABLE stop_times(trip_id,stop_id,stop_sequence,arrival_secs,departure_secs);
    INSERT INTO stop_times VALUES('t','p','1',90900,90900);
    """)
    now=datetime(2026,11,26,0,30,tzinfo=IST)
    result=departures(db,"p",now)
    assert result[0]["service_date"]=="20261125"
    assert result[0]["scheduled_at"]=="2026-11-26T01:15:00+05:30"
    db.execute("INSERT INTO calendar_dates VALUES('s','20261125','2')")
    assert departures(db,"p",now)==[]


def test_network_failure_retains_snapshot():
    async def run():
        p=ReclaimProvider()
        await p.client.aclose()
        def fail(request):
            raise httpx.ConnectError("test network failure",request=request)
        p.client=httpx.AsyncClient(transport=httpx.MockTransport(fail))
        p.vehicles={"retained":{"timestamp":int(time.time())}}
        await p.refresh()
        assert "retained" in p.vehicles and p.failures==1 and not p.healthy()
        assert p.next_retry_seconds>=60
        await p.client.aclose()
    asyncio.run(run())
