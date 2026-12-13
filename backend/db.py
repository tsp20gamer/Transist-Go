import csv
import hashlib
import io
import json
import os
import sqlite3
import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from zipfile import ZipFile
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DB = Path(os.getenv("TRANSITGO_DB", ROOT / "data/transitgo.sqlite"))
IST = ZoneInfo("Asia/Kolkata")


class ManagedConnection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()


def connect(path=None):
    # FastAPI may enter a sync dependency, run its endpoint and close it on
    # different worker threads. Each request still owns its own connection;
    # connections are never shared concurrently between requests.
    target = Path(path or DB)
    readonly = os.getenv('TRANSITGO_DB_READ_ONLY', '0') == '1' and target.resolve() == DB.resolve()
    db = sqlite3.connect(target.resolve().as_uri() + '?mode=ro' if readonly else target,
                         uri=readonly, check_same_thread=False, timeout=3,
                         cached_statements=64, factory=ManagedConnection)
    db.row_factory = sqlite3.Row
    return db


def seconds(value):
    if not value:
        return None
    h, m, s = map(int, value.split(":"))
    if h < 0 or not 0 <= m < 60 or not 0 <= s < 60:
        raise ValueError("Invalid GTFS time")
    return h * 3600 + m * 60 + s


def import_gtfs(archive_path, output=DB):
    """Import into an isolated file, index, then atomically activate."""
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=output.parent, suffix=".sqlite")
    os.close(fd)
    try:
        with ZipFile(archive_path) as archive, connect(temp) as db:
            names = {Path(n).name: n for n in archive.namelist()}
            tables = ["agency", "routes", "stops", "trips", "calendar", "calendar_dates", "feed_info", "shapes", "stop_times"]
            for table in tables:
                name = names.get(table + ".txt")
                if not name:
                    continue
                with archive.open(name) as raw:
                    reader = csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig"))
                    columns = reader.fieldnames
                    extra = ', arrival_secs INTEGER, departure_secs INTEGER' if table == "stop_times" else ""
                    declaration = ", ".join('"' + c + '" TEXT' for c in columns)
                    db.execute(f'CREATE TABLE "{table}" ({declaration}{extra})')
                    insert = f'INSERT INTO "{table}" VALUES ({",".join("?" for _ in range(len(columns) + (2 if extra else 0)))})'
                    batch = []
                    for row in reader:
                        values = [row[c] for c in columns]
                        if extra:
                            values += [seconds(row.get("arrival_time")), seconds(row.get("departure_time"))]
                        batch.append(values)
                        if len(batch) == 5000:
                            db.executemany(insert, batch)
                            batch.clear()
                    db.executemany(insert, batch)
            db.executescript("""
              CREATE TABLE IF NOT EXISTS calendar_dates(service_id TEXT, date TEXT, exception_type TEXT);
              CREATE INDEX route_id_idx ON routes(route_id);
              CREATE INDEX route_name_idx ON routes(route_short_name);
              CREATE INDEX trip_id_idx ON trips(trip_id);
              CREATE INDEX trip_route_idx ON trips(route_id);
              CREATE INDEX stop_id_idx ON stops(stop_id);
              CREATE INDEX stop_location_idx ON stops(stop_lat,stop_lon);
              CREATE INDEX stop_time_idx ON stop_times(stop_id, departure_secs);
              CREATE INDEX trip_time_idx ON stop_times(trip_id, CAST(stop_sequence AS INTEGER));
              CREATE INDEX shape_idx ON shapes(shape_id, CAST(shape_pt_sequence AS INTEGER));
              CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT);
            """)
            digest = hashlib.sha256(Path(archive_path).read_bytes()).hexdigest()
            db.execute("INSERT INTO metadata VALUES ('sha256', ?)", (digest,))
            db.execute("INSERT INTO metadata VALUES ('imported_at', ?)", (datetime.now(IST).isoformat(),))
            db.execute("INSERT INTO metadata VALUES ('maximum_departure_secs', ?)", (str(db.execute('SELECT MAX(departure_secs) FROM stop_times').fetchone()[0] or 86400),))
            db.execute('CREATE INDEX stop_numeric_location_idx ON stops(CAST(stop_lat AS REAL),CAST(stop_lon AS REAL))')
            db.execute("ANALYZE")
        os.replace(temp, output)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def active_services(db, day):
    stamp = day.strftime("%Y%m%d")
    weekday = day.strftime("%A").lower()
    ids = {r[0] for r in db.execute(f"SELECT service_id FROM calendar WHERE start_date<=? AND end_date>=? AND {weekday}='1'", (stamp, stamp))}
    for row in db.execute("SELECT service_id,exception_type FROM calendar_dates WHERE date=?", (stamp,)):
        if row[1] == "1":
            ids.add(row[0])
        elif row[1] == "2":
            ids.discard(row[0])
    return ids


def departures(db, stop_id, now=None, horizon=7200):
    now = now or datetime.now(IST)
    now = now.astimezone(IST)
    try:
        cached = db.execute("SELECT value FROM metadata WHERE key='maximum_departure_secs'").fetchone()
    except sqlite3.OperationalError:
        cached = None  # Existing synthetic fixtures have no metadata table.
    maximum = int(cached[0]) if cached else (db.execute("SELECT MAX(departure_secs) FROM stop_times").fetchone()[0] or 86400)
    output = []
    for offset in range(-(maximum // 86400), horizon // 86400 + 2):
        day = now.date() + timedelta(days=offset)
        midnight = datetime.combine(day, datetime.min.time(), IST)
        start = (now - midnight).total_seconds()
        services = active_services(db, day)
        rows = db.execute("""
          SELECT st.*,t.route_id,t.service_id,t.trip_headsign,r.route_short_name,r.route_long_name
          FROM stop_times st JOIN trips t USING(trip_id) JOIN routes r USING(route_id)
          WHERE st.stop_id=? AND st.departure_secs BETWEEN ? AND ? ORDER BY st.departure_secs LIMIT 500
        """, (stop_id, start, start + horizon))
        for row in rows:
            if row["service_id"] in services:
                record = dict(row)
                record["scheduled_at"] = (midnight + timedelta(seconds=row["departure_secs"])).isoformat()
                record["service_date"] = day.strftime("%Y%m%d")
                record["kind"] = "Scheduled"
                output.append(record)
    return sorted(output, key=lambda r: r["scheduled_at"])[:50]


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", nargs="?", default=str(ROOT / "data/tgsrtc.zip"))
    parser.add_argument("--output", default=str(DB))
    args = parser.parse_args()
    import_gtfs(args.archive, args.output)
    print(json.dumps({"database": args.output, "status": "imported"}))
