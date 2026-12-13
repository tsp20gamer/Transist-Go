"""Calendar-aware, vectorised round-based trip scan (bounded RAPTOR family).
Each trip is scanned separately: no assumption about non-overtaking route patterns.
Only exact stop-ID transfers are supported; no inferred pedestrian edges.
"""
import json
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta
from pathlib import Path
import numpy as np
from .db import connect, DB, ROOT, IST, active_services

INF = 2_000_000_000
VERSION = 1

class Router:
    def __init__(self, database=DB, index_dir=None):
        started = time.perf_counter()
        self.database = Path(database)
        self.lock = threading.RLock()
        self.cache = OrderedDict()
        self.window = None
        self.stats = {}
        with connect(self.database) as db:
            self.version = db.execute("SELECT value FROM metadata WHERE key='sha256'").fetchone()[0]
            self.stops = [dict(r) for r in db.execute('SELECT * FROM stops ORDER BY stop_id')]
            self.trips = [dict(r) for r in db.execute('SELECT t.*,r.route_short_name,r.route_long_name FROM trips t JOIN routes r USING(route_id) ORDER BY trip_id')]
        self.stop_ids = {s['stop_id']: i for i, s in enumerate(self.stops)}
        self.trip_ids = {t['trip_id']: i for i, t in enumerate(self.trips)}
        directory = Path(index_dir or ROOT / 'data/routing-index')
        directory.mkdir(parents=True, exist_ok=True)
        meta = directory / 'metadata.json'
        matrix = directory / 'connections.npy'
        valid = meta.exists() and matrix.exists() and json.loads(meta.read_text()).get('key') == [VERSION, self.version]
        if not valid:
            rows, invalid = [], set()
            with connect(self.database) as db:
                previous = None
                for r in db.execute('SELECT trip_id,stop_id,CAST(stop_sequence AS INTEGER) seq,arrival_secs,departure_secs FROM stop_times ORDER BY trip_id,CAST(stop_sequence AS INTEGER)'):
                    tid = self.trip_ids.get(r['trip_id']); sid = self.stop_ids.get(r['stop_id'])
                    if tid is None or sid is None: continue
                    arr = r['arrival_secs'] if r['arrival_secs'] is not None else r['departure_secs']
                    dep = r['departure_secs'] if r['departure_secs'] is not None else arr
                    if arr is None: continue  # Untimed calls cannot be boarded/alighted.
                    if dep < arr or arr < 0 or r['seq'] < 0: invalid.add(tid)
                    if previous and previous[0] == tid:
                        pt, ps, pq, pa, pd = previous
                        if arr < pd or r['seq'] <= pq: invalid.add(tid)
                        rows.append((pd, arr, tid, ps, sid, pq, r['seq']))
                    previous = (tid, sid, r['seq'], arr, dep)
            data = np.asarray(rows, dtype=np.int32).reshape(-1, 7)
            if invalid: data = data[~np.isin(data[:, 2], list(invalid))]
            np.save(directory / 'connections.tmp.npy', data)
            (directory / 'connections.tmp.npy').replace(matrix)
            meta.write_text(json.dumps({'key': [VERSION, self.version], 'connections': len(data), 'excluded_nonmonotonic_trips': len(invalid)}))
        self.base = np.load(matrix, mmap_mode='r', allow_pickle=False)
        # Persistent stop-to-route relationships; include terminal calls as well.
        route_ids = {rid: i for i, rid in enumerate(sorted({t['route_id'] for t in self.trips}))}
        stop_routes = directory / 'stop_routes.npy'
        if not valid or not stop_routes.exists():
            trip_routes = np.array([route_ids[t['route_id']] for t in self.trips], dtype=np.int32)
            pairs = np.concatenate((np.column_stack((self.base[:, 3], trip_routes[self.base[:, 2]])), np.column_stack((self.base[:, 4], trip_routes[self.base[:, 2]]))))
            pairs = np.unique(pairs, axis=0)
            np.save(directory / 'stop_routes.tmp.npy', pairs)
            (directory / 'stop_routes.tmp.npy').replace(stop_routes)
        self.stop_routes = np.load(stop_routes, mmap_mode='r', allow_pickle=False)
        self.stats['stop_route_relationships'] = len(self.stop_routes)
        self.stats.update(json.loads(meta.read_text()))
        self.stats['initialization_ms'] = round((time.perf_counter() - started) * 1000, 2)

    def timetable(self, anchor, low=0, high=172799):
        key = (anchor, low, high)
        if self.window and self.window[0] == key: return self.window[1:]
        start = datetime.combine(anchor, datetime.min.time(), IST)
        pieces, runs = [], []
        maxday = int(self.base[:, 1].max(initial=86400)) // 86400
        with connect(self.database) as db:
            for offset in range(-maxday, 2):
                day = anchor + timedelta(days=offset)
                active = active_services(db, day)
                eligible = np.array([t['service_id'] in active for t in self.trips], dtype=bool)
                source = self.base
                mask = eligible[source[:, 2]] & (source[:, 0] + offset * 86400 >= low) & (source[:, 1] + offset * 86400 <= high)
                piece = source[mask]
                if not len(piece): continue
                tids = np.unique(piece[:, 2])
                lookup = np.full(len(self.trips), -1, dtype=np.int32)
                lookup[tids] = np.arange(len(tids), dtype=np.int32) + len(runs)
                piece[:, 2] = lookup[piece[:, 2]]
                runs.extend((int(tid), day.strftime('%Y%m%d')) for tid in tids)
                piece[:, :2] += offset * 86400
                pieces.append(piece)
        data = np.concatenate(pieces) if pieces else np.empty((0, 7), dtype=np.int32)
        self.window = (key, data, runs, start)
        return data, runs, start

    @staticmethod
    def scan(data, run_count, stop_count, origin, destination, low, high, boards, transfer, reverse):
        mask = (data[:, 0] >= low) & (data[:, 1] <= high)
        c = data if mask.all() else data[mask]
        labels = np.full((boards + 1, stop_count), -INF if reverse else INF, dtype=np.int32)
        parents = np.full((boards + 1, stop_count), -1, dtype=np.int32)
        boardings = []
        labels[0, destination if reverse else origin] = high if reverse else low
        if not len(c): return [], 0
        dep, arr, run, frm, to, fs, ts = (c[:, i] for i in range(7))
        indices = np.arange(len(c), dtype=np.int32)
        results = []
        for k in range(1, boards + 1):
            wait = transfer if k > 1 else 0
            eligible = arr + wait <= labels[k - 1, to] if reverse else dep >= labels[k - 1, frm] + wait
            # Avoid counting staying aboard a run as an additional transfer.
            if k > 1:
                previous = parents[k - 1, to if reverse else frm]
                eligible &= (previous < 0) | (run != c[np.maximum(previous, 0), 2])
            if not eligible.any(): break
            sequence = np.full(run_count, -INF if reverse else INF, dtype=np.int32)
            if reverse: np.maximum.at(sequence, run[eligible], ts[eligible])
            else: np.minimum.at(sequence, run[eligible], fs[eligible])
            board = np.full(run_count, INF, dtype=np.int32)
            chosen = eligible & ((ts if reverse else fs) == sequence[run])
            np.minimum.at(board, run[chosen], indices[chosen])
            boardings.append(board)
            usable = ts <= sequence[run] if reverse else fs >= sequence[run]
            usable &= board[run] != INF
            target, values = (frm, dep) if reverse else (to, arr)
            if reverse: np.maximum.at(labels[k], target[usable], values[usable])
            else: np.minimum.at(labels[k], target[usable], values[usable])
            best = usable & (values == labels[k, target])
            pick = np.full(stop_count, INF, dtype=np.int32)
            np.minimum.at(pick, target[best], indices[best])
            parents[k] = np.where(pick == INF, -1, pick)
            end = origin if reverse else destination
            if parents[k, end] < 0: continue
            path, node = [], end
            for level in range(k, 0, -1):
                edge = int(parents[level, node]); boarding = int(boardings[level - 1][c[edge, 2]])
                a, b = (edge, boarding) if reverse else (boarding, edge)
                path.append((int(c[a, 2]), int(c[a, 3]), int(c[b, 4]), int(c[a, 5]), int(c[b, 6]), int(c[a, 0]), int(c[b, 1])))
                node = int(c[boarding, 4 if reverse else 3])
            if not reverse: path.reverse()
            results.append(path)
        return results, len(c)

    def plan(self, origin, destination, when, mode='depart', max_transfers=3, min_transfer=120, rank='arrival'):
        started = time.perf_counter()
        if origin not in self.stop_ids or destination not in self.stop_ids: raise ValueError('Select an existing GTFS stop.')
        if origin == destination: raise ValueError('Choose two different stops.')
        when = when.astimezone(IST)
        if not 0 <= max_transfers <= 4 or not 120 <= min_transfer <= 3600: raise ValueError('Invalid search bounds.')
        if mode not in ('depart', 'arrive'): raise ValueError('Use depart or arrive mode.')
        key = (origin, destination, when.isoformat(), mode, max_transfers, min_transfer, rank)
        with self.lock:
            if key in self.cache:
                value = json.loads(self.cache[key]); self.cache.move_to_end(key)
                value['metrics'] = {**value['metrics'], 'cache_hit': True, 'query_ms': round((time.perf_counter() - started) * 1000, 2)}
                return value
            reverse = mode == 'arrive'
            anchor = when.date() - timedelta(days=1 if reverse else 0)
            start = datetime.combine(anchor, datetime.min.time(), IST)
            point = int((when - start).total_seconds())
            low, high = (max(0, point - 86400), point) if reverse else (point, min(172799, point + 86400))
            data, runs, start = self.timetable(anchor, low, high)
            paths, scanned = self.scan(data, len(runs), len(self.stops), self.stop_ids[origin], self.stop_ids[destination], low, high, max_transfers + 1, min_transfer, reverse)
            # A second departure profile provides a later alternative where available.
            if paths:
                l, h = (low, max(p[-1][6] for p in paths) - 1) if reverse else (min(p[0][5] for p in paths) + 1, high)
                extra, _ = self.scan(data, len(runs), len(self.stops), self.stop_ids[origin], self.stop_ids[destination], l, h, max_transfers + 1, min_transfer, reverse)
                paths += extra
            output, seen = [], set()
            for path in paths:
                identity = tuple((p[0], p[3], p[4]) for p in path)
                if identity in seen: continue
                seen.add(identity)
                legs = []
                for run, frm, to, fs, ts, dep, arr in path:
                    tid, service_date = runs[run]; trip = self.trips[tid]
                    legs.append({'trip_id': trip['trip_id'], 'route_id': trip['route_id'], 'route': trip['route_short_name'] or trip['route_long_name'], 'headsign': trip.get('trip_headsign') or trip.get('trip_short_name'), 'service_date': service_date, 'direction_id': trip.get('direction_id'), 'from': self.stops[frm], 'to': self.stops[to], 'from_sequence': fs, 'to_sequence': ts, 'departure': (start + timedelta(seconds=dep)).isoformat(), 'arrival': (start + timedelta(seconds=arr)).isoformat(), 'duration_seconds': arr - dep, 'live': {'status': 'unavailable', 'reason': 'Scheduled service; no eligible real-time prediction.'}})
                initial = 0 if reverse else path[0][5] - point
                waiting = sum(path[i][5] - path[i - 1][6] for i in range(1, len(path)))
                output.append({'id': '|'.join(f"{l['trip_id']}:{l['service_date']}:{l['from_sequence']}:{l['to_sequence']}" for l in legs), 'legs': legs, 'departure': legs[0]['departure'], 'arrival': legs[-1]['arrival'], 'duration_seconds': path[-1][6] - path[0][5], 'in_vehicle_seconds': sum(p[6] - p[5] for p in path), 'initial_wait_seconds': initial, 'transfer_wait_seconds': waiting, 'waiting_seconds': initial + waiting, 'walking_seconds': None, 'walking_distance_m': None, 'transfers': len(path) - 1, 'fare': None, 'confidence': 'GTFS schedule only; some source times are timepoint=0 estimates. No street walking or fare data.', 'static': True})
            output = [j for j in output if not any(o is not j and o['arrival'] <= j['arrival'] and o['departure'] >= j['departure'] and o['transfers'] <= j['transfers'] and (o['arrival'], o['departure'], o['transfers']) != (j['arrival'], j['departure'], j['transfers']) for o in output)]
            sorters = {'arrival': lambda j: (j['arrival'], j['transfers'], j['duration_seconds']), 'duration': lambda j: (j['duration_seconds'], j['transfers'], j['arrival']), 'transfers': lambda j: (j['transfers'], j['arrival']), 'waiting': lambda j: (j['waiting_seconds'], j['arrival']), 'walking': lambda j: (j['arrival'], j['transfers'])}
            if reverse and rank == 'arrival': output.sort(key=lambda j: (j['departure'], -j['transfers']), reverse=True)
            else: output.sort(key=sorters.get(rank, sorters['arrival']))
            result = {'origin': self.stops[self.stop_ids[origin]], 'destination': self.stops[self.stop_ids[destination]], 'requested_at': when.isoformat(), 'mode': mode, 'min_transfer_seconds': min_transfer, 'max_transfers': max_transfers, 'itineraries': output[:8], 'dataset': self.version, 'limitations': ['24-hour search horizon; at most 4 transfers.', 'Transfers only at an identical GTFS stop ID. Street walking and cross-platform transfers unavailable.', 'Ranking compares returned alternatives, not every possible departure profile.', 'Bus schedules are source estimates, not guaranteed arrivals.'], 'metrics': {'query_ms': round((time.perf_counter() - started) * 1000, 2), 'cache_hit': False, 'connections_in_window': scanned, 'index': self.stats}}
            self.cache[key] = json.dumps(result)
            while len(self.cache) > 64: self.cache.popitem(last=False)
            return result
