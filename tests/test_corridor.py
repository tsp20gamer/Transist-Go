import asyncio
from datetime import date
import json
from pathlib import Path
import time
import httpx

from backend.corridor import inventory, connections, ordered_calls, approaching
from backend.db import connect
from backend.providers import ReclaimProvider, freshness
from backend.shared_cache import SharedCache


def test_verified_stops_and_candidates():
    data=inventory()
    assert not data["targets"]["Cineplanet Kompally"]
    assert not next(c for c in data["candidates"] if c["name"]=="272GS")["found"]
    assert data["targets"]["Shapur Nagar"][0]["stop_id"]=="G1qKP8Cw"
    # Girmpur variant visits the junction, but not Bahadurpally village.
    variant=next(v for v in data["variants"] if v["route_id"]=="lf7mEXbT")
    assert "Bahadurpally X Road" in variant["targets"]
    assert "Bahadurpally" not in variant["targets"]


def test_direct_reverse_and_transfer():
    with connect() as db:
        forward=connections(db,"G1qKP8Cw","uQKKCFz2",date(2026,11,26),allow_transfers=False)
        assert forward["direct_total"]==15
        assert forward["summary"]["first"].endswith("05:43:41+05:30")
        reverse=connections(db,"6Jqr3bj1","IhCYXkvc",date(2026,11,26),allow_transfers=False)
        assert reverse["direct_total"]==17
        direct=connections(db,"G1qKP8Cw","6KuJg9Zb",date(2026,11,26))
        assert not direct["direct"]
        assert direct["transfers"]
        for transfer in direct["transfers"]:
            a,b=transfer["legs"]
            assert a["destination"]["stop_id"]==b["origin"]["stop_id"]
            assert 120<=b["departure"]-a["arrival"]<=1800
            assert int(a["origin"]["stop_sequence"])<int(a["destination"]["stop_sequence"])


def test_direction_is_stop_order():
    trip=inventory()["trips"][next(iter(inventory()["trips"]))]
    a,b=trip["stops"][0],trip["stops"][-1]
    assert ordered_calls(trip,a["stop_id"],b["stop_id"])
    assert not ordered_calls(trip,b["stop_id"],a["stop_id"])


def test_approach_requires_matching_order_heading_and_fix():
    trip={"trip_id":"t","stops":[{"stop_id":str(i),"stop_sequence":str(i),"stop_lat":17+i*.01,"stop_lon":78} for i in range(3)]}
    v={"trip_id":"t","lat":17.005,"lon":78,"speed":5,"bearing":0}
    assert approaching(v,trip,"2")
    assert approaching({**v,"bearing":180},trip,"2") is None
    assert approaching({**v,"trip_id":"other"},trip,"2") is None
    assert approaching(v,trip,"0") is None
    assert approaching({**v,"speed":0},trip,"2") is None


def test_shared_lease_and_snapshot(tmp_path):
    a=SharedCache(tmp_path/"shared.db")
    b=SharedCache(tmp_path/"shared.db")
    assert a.acquire()
    assert not b.acquire()
    a.publish({"last_success":123},30)
    assert b.read()["last_success"]==123
    assert not b.acquire()


def test_simultaneous_refresh_and_circuit_recovery(tmp_path):
    async def run():
        provider=ReclaimProvider(tmp_path/"state.db")
        await provider.client.aclose()
        calls=[]
        async def failure(req):
            calls.append(req.url.path)
            await asyncio.sleep(.01)
            raise httpx.ConnectError("temporary failure",request=req)
        provider.client=httpx.AsyncClient(transport=httpx.MockTransport(failure))
        await asyncio.gather(provider.refresh(),provider.refresh(),provider.refresh())
        assert provider.attempts==1
        assert len(calls)==3
        for _ in range(2):
            with provider.shared.connect() as db:
                db.execute("UPDATE provider_state SET next_allowed=0")
            await provider.refresh()
        assert provider.circuit_state=="open"
        attempts=provider.attempts
        await provider.refresh()
        assert provider.attempts==attempts
        await provider.client.aclose()
        now=int(time.time())
        def success(req):
            payload={"header":{"gtfsRealtimeVersion":"2.0","incrementality":"FULL_DATASET","timestamp":str(now)},"entity":[]}
            if "status" in req.url.path:
                payload={"network":"tgsrtc","feed_time":now}
            return httpx.Response(200,json=payload)
        provider.client=httpx.AsyncClient(transport=httpx.MockTransport(success))
        with provider.shared.connect() as db:
            db.execute("UPDATE provider_state SET next_allowed=0")
        await provider.refresh()
        assert provider.healthy() and provider.circuit_state=="closed"
        other=ReclaimProvider(tmp_path/"state.db")
        other.hydrate()
        assert other.last_success==provider.last_success and other.attempts==provider.attempts
        await provider.client.aclose()
        await other.client.aclose()
    asyncio.run(run())


def test_local_public_api_and_invalid_stops():
    from fastapi.testclient import TestClient
    from backend.app import app
    with TestClient(app) as client:
        assert client.get("/api/local/vehicles").json()["vehicles"]==[]
        assert client.get("/api/local/connections?origin=invalid&destination=uQKKCFz2").status_code==400
        response=client.get("/api/local/connections?origin=G1qKP8Cw&destination=uQKKCFz2&day=2026-11-26").json()
        assert response["direct_total"]==15


def test_proximity_and_wrong_route_do_not_establish_corridor_match():
    from backend.local_api import relevant_vehicles
    class EvaluationFixture:
        vehicles={
            "unmatched":{"id":"unmatched","trip_id":None,"route_id":None,"timestamp":int(time.time()),"lat":17.55,"lon":78.44},
            "wrong-route":{"id":"wrong-route","trip_id":next(iter(inventory()["trips"])),"route_id":"incorrect","timestamp":int(time.time()),"lat":17.55,"lon":78.44},
        }
        def hydrate(self):pass
        def predictions(self):return []
        def healthy(self):return True
    with connect() as db:
        assert relevant_vehicles(EvaluationFixture(),db)==[]


def test_shape_consistency_checks_segments_not_just_vertices():
    from backend.corridor import distance_to_shape
    shape=[[78,17],[78,18]]
    assert distance_to_shape([78,17.5],shape)<1
    assert distance_to_shape([79,17.5],shape)>250


def test_retry_after_is_not_shortened(tmp_path):
    async def run():
        p=ReclaimProvider(tmp_path/"retry.db")
        await p.client.aclose()
        p.client=httpx.AsyncClient(transport=httpx.MockTransport(
            lambda req:httpx.Response(429,headers={"Retry-After":"7200"})))
        await p.refresh()
        assert p.next_retry_seconds>=7200
        await p.client.aclose()
    asyncio.run(run())
