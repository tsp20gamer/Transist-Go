import asyncio
import httpx
from backend.providers import ReclaimProvider


def test_invalid_response_and_rate_limit():
    async def run():
        p=ReclaimProvider()
        await p.client.aclose()
        p.client=httpx.AsyncClient(transport=httpx.MockTransport(lambda req:httpx.Response(200,json={"bad":True})))
        await p.refresh()
        assert p.failures==1 and p.vehicles=={} and not p.healthy()
        await p.client.aclose()
        p.client=httpx.AsyncClient(transport=httpx.MockTransport(lambda req:httpx.Response(429,headers={"Retry-After":"120"})))
        await p.refresh()
        assert p.failures==2 and p.next_retry_seconds>=120
        await p.client.aclose()
    asyncio.run(run())


def test_private_api_guard_and_last_known_snapshot():
    import importlib
    import json
    import secrets
    from pathlib import Path
    from fastapi.testclient import TestClient
    module=importlib.import_module("backend.app")
    snapshot=json.loads(Path("evidence/http/vehicle_positions.body").read_bytes())
    with TestClient(module.app) as client:
        p=ReclaimProvider()
        p.vehicles=__import__("backend.providers",fromlist=["parse_vehicles"]).parse_vehicles(snapshot)
        module.provider=p
        module.PRIVATE=True
        module.TOKEN=secrets.token_urlsafe(32)
        try:
            assert client.get("/api/vehicles").status_code==401
            headers={"X-Pilot-Token":module.TOKEN}
            assert client.get("/api/vehicles",headers=headers).json()==[]
            response=client.get("/api/vehicles?categories=LAST%20KNOWN",headers=headers)
            assert response.status_code==200 and response.json()
            record=response.json()[0]
            detail=client.get("/api/vehicles/"+record["id"],headers=headers)
            assert detail.status_code==200
            assert detail.json()["freshness"]=="LAST KNOWN"
        finally:
            asyncio.run(p.client.aclose())
            module.provider=None
            module.PRIVATE=False
            module.TOKEN=""
