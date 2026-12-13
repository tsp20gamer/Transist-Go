"""SQLite WAL snapshot cache and expiring lease, shared across local processes."""
import json
import sqlite3
import time
import uuid
from pathlib import Path


class SharedCache:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.owner = uuid.uuid4().hex
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("""CREATE TABLE IF NOT EXISTS provider_state
               (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT,
                owner TEXT, lease_until REAL DEFAULT 0, next_allowed REAL DEFAULT 0)""")
            db.execute("INSERT OR IGNORE INTO provider_state(id) VALUES(1)")

    def connect(self):
        return sqlite3.connect(self.path, timeout=5)

    def read(self):
        with self.connect() as db:
            row = db.execute("SELECT payload FROM provider_state WHERE id=1").fetchone()
        return json.loads(row[0]) if row[0] else None

    def acquire(self, now=None):
        now = now or time.time()
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            changed = db.execute("""UPDATE provider_state SET owner=?,lease_until=?
              WHERE id=1 AND lease_until<=? AND next_allowed<=?""",
              (self.owner, now + 60, now, now)).rowcount
        return bool(changed)

    def publish(self, payload, delay):
        now = time.time()
        with self.connect() as db:
            db.execute("""UPDATE provider_state SET payload=?,next_allowed=?,lease_until=0,owner=NULL
               WHERE id=1 AND owner=?""", (json.dumps(payload), now + max(30,delay), self.owner))

    def release(self):
        with self.connect() as db:
            db.execute("UPDATE provider_state SET lease_until=0,owner=NULL WHERE id=1 AND owner=?", (self.owner,))

class LeaseOnlyCache(SharedCache):
    """Coordinate polling without writing positions or trip updates to disk.

    Full snapshot cache remains available for explicitly permitted integrations,
    but the application default uses this metadata-only implementation.
    """
    @staticmethod
    def redact(payload):
        allowed = {'received_at','last_success','latency_ms','failures','consecutive_failures','error','header_time','next_retry_seconds','circuit_state','attempts','successes','http_requests','http_successes','http_failures'}
        return {k:v for k,v in payload.items() if k in allowed}
    def read(self):
        value=super().read()
        return self.redact(value) if value else None
    def publish(self,payload,delay):
        super().publish(self.redact(payload),delay)
