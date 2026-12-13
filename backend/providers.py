import asyncio
import math
import os
import random
import time
from collections import Counter
from email.utils import parsedate_to_datetime
from typing import Protocol
from .shared_cache import SharedCache

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError


class GPSProvider(Protocol):
    async def refresh(self) -> None: ...


class TGSRTCProvider(GPSProvider, Protocol):
    """Reserved for an operator-authorised integration."""


class MapplsProvider(GPSProvider, Protocol):
    """Reserved for an authorised, fleet-scoped project."""


def timestamp(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    try:
        number = float(value)
        return int(number) if math.isfinite(number) and number > 0 and number.is_integer() else None
    except ValueError:
        return None


THRESHOLDS = tuple(int(os.getenv(k, v)) for k, v in [
    ("LIVE_SECONDS", "90"), ("DELAYED_SECONDS", "300"), ("STALE_SECONDS", "900")])
if list(THRESHOLDS) != sorted(set(THRESHOLDS)):
    raise ValueError("Freshness thresholds must strictly increase")


def freshness(value, now=None):
    stamp = timestamp(value)
    age = (now or time.time()) - stamp if stamp else None
    if age is None or age < 0:
        return "UNKNOWN", None
    for label, limit in zip(("LIVE", "DELAYED", "STALE"), THRESHOLDS):
        if age <= limit:
            return label, int(age)
    return "LAST KNOWN", int(age)


class Header(BaseModel):
    gtfsRealtimeVersion: str
    incrementality: str
    timestamp: str | int


class Feed(BaseModel):
    model_config = ConfigDict(extra="ignore")
    header: Header
    entity: list[dict]


def validate_feed(payload):
    feed = Feed.model_validate(payload)
    if feed.header.incrementality != "FULL_DATASET" or feed.header.gtfsRealtimeVersion != "2.0" or not timestamp(feed.header.timestamp):
        raise ValueError("Unsupported feed")
    return feed


def number(value, low, high):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and low <= value <= high else None


def parse_vehicles(payload):
    feed = validate_feed(payload)
    output = {}
    for entity in feed.entity:
        v = entity.get("vehicle")
        if not isinstance(v, dict):
            continue
        position, vehicle, trip = (v.get(k) or {} for k in ("position", "vehicle", "trip"))
        if not all(isinstance(x, dict) for x in (position, vehicle, trip)):
            continue
        vid = vehicle.get("id") or entity.get("id")
        if not isinstance(vid, (str, int)):
            continue
        record = {
            "id": str(vid), "registration": vehicle.get("licensePlate") or vehicle.get("label"),
            "lat": number(position.get("latitude"), -90, 90),
            "lon": number(position.get("longitude"), -180, 180),
            "speed": number(position.get("speed"), 0, 200),
            "bearing": number(position.get("bearing"), 0, 360),
            "timestamp": timestamp(v.get("timestamp")),
            "trip_id": trip.get("tripId"), "route_id": trip.get("routeId"),
            "service_date": trip.get("startDate"),
        }
        existing = output.get(str(vid))
        if existing is None or (record["timestamp"] or 0) > (existing["timestamp"] or 0):
            output[str(vid)] = record
    return output


class StaticGTFSProvider:
    def __init__(self, db):
        self.db = db

    def match(self, vehicle):
        if not vehicle.get("trip_id"):
            return None
        row = self.db.execute("""SELECT t.*,r.route_short_name,r.route_long_name
          FROM trips t JOIN routes r USING(route_id) WHERE trip_id=?""", (vehicle["trip_id"],)).fetchone()
        return dict(row) if row and (not vehicle.get("route_id") or row["route_id"] == vehicle["route_id"]) else None


class ReclaimProvider:
    def __init__(self, cache_path=None):
        self.shared = SharedCache(cache_path) if cache_path else None
        self._refresh_lock = asyncio.Lock()
        self.circuit_state = "closed"
        self.http_requests = 0
        self.http_successes = 0
        self.http_failures = 0
        self.attempts = 0
        self.successes = 0
        self.vehicles = {}
        self.updates = []
        self.status = {}
        self.received_at = None
        self.last_success = None
        self.latency_ms = None
        self.failures = 0
        self.consecutive_failures = 0
        self.error = None
        self.header_time = None
        self.next_retry_seconds = 30
        self.client = httpx.AsyncClient(timeout=httpx.Timeout(15), headers={"User-Agent": "TransitGo-private-evaluation/0.2"})
        self.cached = {}
        self.etags = {}

    async def get(self, name):
        self.http_requests += 1
        try:
            result = await self._get(name)
            self.http_successes += 1
            return result
        except (httpx.HTTPError, ValueError, asyncio.CancelledError):
            self.http_failures += 1
            raise

    async def _get(self, name):
        headers = {"If-None-Match": self.etags[name]} if name in self.etags else {}
        response = await self.client.get(f"https://maps.reclaim.city/tgsrtc/rt/{name}.json", headers=headers)
        if response.status_code == 304:
            return self.cached[name]
        if response.status_code == 429:
            value = response.headers.get("Retry-After", "60")
            try:
                delay = float(value)
            except ValueError:
                try:
                    delay = parsedate_to_datetime(value).timestamp() - time.time()
                except (ValueError, TypeError, OverflowError):
                    delay = 60
            self.next_retry_seconds = max(30, delay) if math.isfinite(delay) else 60
        response.raise_for_status()
        if len(response.content) > 12 * 1024 * 1024:
            raise ValueError("Feed exceeds size limit")
        payload = response.json()
        self.cached[name] = payload
        if response.headers.get("etag"):
            self.etags[name] = response.headers["etag"]
        return payload

    def snapshot(self):
        fields = ("vehicles", "updates", "status", "received_at", "last_success",
                  "latency_ms", "failures", "consecutive_failures", "error", "header_time",
                  "next_retry_seconds", "circuit_state", "attempts", "successes",
                  "http_requests", "http_successes", "http_failures")
        return {field: getattr(self, field) for field in fields}

    def hydrate(self):
        state = self.shared.read() if self.shared else None
        if state:
            for field in self.snapshot():
                if field in state:
                    setattr(self, field, state[field])

    async def refresh(self):
        if self._refresh_lock.locked():
            return
        async with self._refresh_lock:
            self.hydrate()
            if self.shared and not self.shared.acquire():
                return
            try:
                if self.circuit_state == "open":
                    self.circuit_state = "half-open"
                await self._refresh()
                if self.shared:
                    self.shared.publish(self.snapshot(), self.next_retry_seconds)
            finally:
                if self.shared:
                    self.shared.release()

    async def _refresh(self):
        started = time.monotonic()
        self.attempts += 1
        try:
            results = await asyncio.wait_for(asyncio.gather(
                *(self.get(n) for n in ("vehicle_positions", "trip_updates", "status")),
                return_exceptions=True), timeout=25)
            for result in results:
                if isinstance(result, BaseException):
                    raise result
            v, u, status = results
            parsed = parse_vehicles(v)
            updates = validate_feed(u)
            for entry in updates.entity:
                update = entry.get("tripUpdate")
                if not isinstance(update, dict):
                    raise ValueError("Invalid trip update")
                if not isinstance(update.get("trip"), dict) or not isinstance(update.get("stopTimeUpdate", []), list):
                    raise ValueError("Invalid trip update fields")
                for stop in update.get("stopTimeUpdate", []):
                    if not isinstance(stop, dict) or not isinstance(stop.get("arrival", {}), dict):
                        raise ValueError("Invalid arrival prediction")
            header_time = timestamp(v["header"]["timestamp"])
            if self.header_time and header_time < self.header_time:
                raise ValueError("Regressing feed")
            if not isinstance(status, dict) or status.get("network") != "tgsrtc":
                raise ValueError("Invalid status schema")
            # Independently updated files must share the same observation epoch.
            if timestamp(updates.header.timestamp) != header_time or timestamp(status.get("feed_time")) != header_time:
                raise ValueError("Feed publication mismatch; retaining previous coherent snapshot")
            self.vehicles, self.updates, self.status = parsed, updates.entity, status
            self.header_time = header_time
            self.received_at = self.last_success = time.time()
            self.error = None
            self.successes += 1
            self.circuit_state = "closed"
            self.consecutive_failures = 0
            # Slow connections back off slightly, always within the published fair-use floor.
            self.next_retry_seconds = 45 if time.monotonic() - started > 10 else 30
        except (httpx.HTTPError, ValueError, TypeError, KeyError, TimeoutError, ValidationError) as error:
            self.failures += 1
            self.consecutive_failures += 1
            self.circuit_state = "open" if self.consecutive_failures >= 3 else "closed"
            self.error = (str(error) or type(error).__name__)[:240]
            self.next_retry_seconds = max(self.next_retry_seconds, min(900, 30 * 2 ** min(self.consecutive_failures, 5)))
        finally:
            self.latency_ms = round((time.monotonic() - started) * 1000)

    def healthy(self):
        return bool(self.header_time and time.time() - self.header_time <= 120 and not self.error)

    async def run(self):
        while True:
            await self.refresh()
            await asyncio.sleep(self.next_retry_seconds + random.uniform(0, 3))

    def predictions(self):
        if not self.healthy():
            return []
        now = time.time()
        output = []
        for entry in self.updates:
            update = entry.get("tripUpdate") or {}
            if freshness(update.get("timestamp"), now)[0] != "LIVE":
                continue
            trip = update.get("trip") or {}
            for stop in update.get("stopTimeUpdate") or []:
                arrival = timestamp((stop.get("arrival") or {}).get("time"))
                if arrival and arrival >= now:
                    output.append({**stop, "trip_id": trip.get("tripId"), "service_date": trip.get("startDate"),
                                   "predicted_at": arrival, "vehicle_id": (update.get("vehicle") or {}).get("id")})
        return output

    def distribution(self):
        self.hydrate()
        counts = Counter(freshness(v["timestamp"])[0] for v in self.vehicles.values())
        return {key: counts[key] for key in ("LIVE", "DELAYED", "STALE", "LAST KNOWN", "UNKNOWN")}
