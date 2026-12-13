"""Explicit real network integration test. Run from the TransitGo directory."""
import asyncio
import importlib
import json
import secrets
import time
from fastapi.testclient import TestClient
from backend.providers import ReclaimProvider

async def run():
    provider = ReclaimProvider()
    await provider.refresh()
    result = {"checked_at":time.time(),"total":len(provider.vehicles),
              "freshness":provider.distribution(),"healthy":provider.healthy(),
              "status":provider.status,"error":provider.error,
              "latency_ms":provider.latency_ms,"predictions":len(provider.predictions())}
    module = importlib.import_module("backend.app")
    # No background poll is started. The exact production endpoints receive
    # the just-fetched, real provider snapshot in this local TestClient.
    with TestClient(module.app) as client:
        module.provider = provider
        module.PRIVATE = True
        module.TOKEN = secrets.token_urlsafe(32)
        assert client.get("/api/vehicles").status_code == 401
        headers = {"X-Pilot-Token": module.TOKEN}
        data = client.get("/api/vehicles",headers=headers)
        assert data.status_code == 200
        vehicles = data.json()
        result["live_api_records"] = len(vehicles)
        result["live_integration_passed"] = bool(vehicles) and provider.healthy()
        result["all_api_records_recent"] = bool(vehicles) and all(v["freshness"] == "LIVE" and v["age"] <= 90 for v in vehicles)
        if vehicles:
            detail = client.get("/api/vehicles/"+vehicles[0]["id"],headers=headers)
            assert detail.status_code == 200
            result["vehicle_detail_passed"] = True
        diagnostics = client.get("/api/status",headers=headers)
        assert diagnostics.status_code == 200
        result["matched"] = diagnostics.json()["matched"]
        module.provider = None
        module.PRIVATE = False
        module.TOKEN = ""
    await provider.client.aclose()
    from pathlib import Path
    Path("evidence/step02-live-integration.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))

if __name__ == "__main__":
    asyncio.run(run())
