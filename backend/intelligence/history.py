"""Permission-gated vehicle-only history. No database is created in disabled mode."""
import csv,gzip,hashlib,io,json,sqlite3,time
from dataclasses import dataclass,field
from pathlib import Path

FIELDS=frozenset({'id','timestamp','lat','lon','speed','bearing','trip_id','route_id','service_date','association_method','shape_id','progress_m','segment_index','quality_flags','provenance'})
@dataclass(frozen=True)
class RetentionPolicy:
    enabled:bool=False
    permission_ref:str|None=None
    retention_days:int=0
    approved_retention_days:int=0
    approved_fields:frozenset=field(default_factory=frozenset)
    fixture_only:bool=False

class HistoryStore:
    def __init__(self,path,policy=RetentionPolicy()):
        self.path=Path(path);self.policy=policy
        if not policy.enabled:return
        if not policy.fixture_only and (not policy.permission_ref or policy.retention_days<1 or policy.retention_days>policy.approved_retention_days or not FIELDS.issubset(policy.approved_fields)):
            raise PermissionError('Document field scope and approved retention before enabling live history.')
        if policy.fixture_only and not 1<=policy.retention_days<=30:raise ValueError('Fixture retention must be bounded.')
        self.path.parent.mkdir(parents=True,exist_ok=True)
        with self.connection() as db:
            db.executescript('''PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS observations(key TEXT PRIMARY KEY,vehicle_id TEXT,observed_at INTEGER,lat REAL,lon REAL,route_id TEXT,trip_id TEXT,shape_id TEXT,segment_index INTEGER,progress_m REAL,quality TEXT,association_method TEXT,provenance TEXT,raw_gzip BLOB);
            CREATE INDEX IF NOT EXISTS vehicle_time ON observations(vehicle_id,observed_at);
            CREATE INDEX IF NOT EXISTS route_segment_time ON observations(route_id,shape_id,segment_index,observed_at);
            ''')
    def connection(self):return sqlite3.connect(self.path)
    def require(self):
        if not self.policy.enabled:raise PermissionError('Persistent live collection is disabled.')
    def insert_batch(self,records,now=None):
        self.require();now=time.time() if now is None else now;records=list(records)
        if len(records)>1000:raise ValueError('Batch exceeds 1000 observations.')
        prepared=[];expired=0
        for raw in records:
            if set(raw)-FIELDS:raise ValueError('Unapproved fields; passenger location/history is never accepted.')
            if self.policy.fixture_only and raw.get('provenance')!='synthetic':raise PermissionError('Fixture store cannot contain real observations.')
            if not self.policy.fixture_only and raw.get('provenance')!='permitted_upstream':raise PermissionError('Explicit upstream provenance is required.')
            stamp=raw.get('timestamp')
            if isinstance(stamp,bool) or not isinstance(stamp,(int,float)) or not 0<stamp<=now+5:raise ValueError('Invalid observation time.')
            if stamp<now-self.policy.retention_days*86400:expired+=1;continue
            blob=json.dumps(raw,sort_keys=True,allow_nan=False,separators=(',',':')).encode();key=hashlib.sha256(json.dumps([str(raw['id']),int(stamp),raw['provenance']]).encode()).hexdigest()
            prepared.append((key,str(raw['id']),int(stamp),raw.get('lat'),raw.get('lon'),raw.get('route_id'),raw.get('trip_id'),raw.get('shape_id'),raw.get('segment_index'),raw.get('progress_m'),json.dumps(raw.get('quality_flags',[])),raw.get('association_method'),raw['provenance'],gzip.compress(blob)))
        with self.connection() as db:
            before=db.total_changes;db.executemany('INSERT OR IGNORE INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',prepared);inserted=db.total_changes-before
            purged=db.execute('DELETE FROM observations WHERE observed_at<?',(now-self.policy.retention_days*86400,)).rowcount
        return {'inserted':inserted,'duplicates':len(prepared)-inserted,'expired_rejected':expired,'purged':purged}
    def purge(self,now=None):
        self.require();cutoff=(time.time() if now is None else now)-self.policy.retention_days*86400
        with self.connection() as db:return db.execute('DELETE FROM observations WHERE observed_at<?',(cutoff,)).rowcount
    def export_gzip(self,destination):
        self.require();self.purge()
        with self.connection() as db,gzip.open(destination,'wt',encoding='utf-8') as out:
            for row in db.execute('SELECT raw_gzip FROM observations ORDER BY observed_at'):
                out.write(gzip.decompress(row[0]).decode()+'\n')
    def aggregate_segments(self,training_end,evaluation_start):
        self.require()
        if training_end>=evaluation_start:raise ValueError('Training and evaluation periods must be separated.')
        self.purge()
        with self.connection() as db:
            db.row_factory=sqlite3.Row
            rows=db.execute('SELECT vehicle_id,observed_at,route_id,trip_id,shape_id,segment_index,progress_m,quality,provenance FROM observations WHERE observed_at<=? AND association_method=? ORDER BY vehicle_id,observed_at',(training_end,'source_confirmed'))
            previous={};groups={}
            for row in rows:
                r=dict(row);p=previous.get(r['vehicle_id']);previous[r['vehicle_id']]=r
                if not p or json.loads(r['quality']) or json.loads(p['quality']):continue
                if not all(r[k] is not None and r[k]==p[k] for k in ('route_id','trip_id','shape_id','segment_index')):continue
                dt=r['observed_at']-p['observed_at'];delta=(r['progress_m'] or 0)-(p['progress_m'] or 0)
                if not 10<=dt<=180 or not 10<=delta<=55*dt:continue
                key=(r['route_id'],r['shape_id'],r['segment_index']);groups.setdefault(key,[]).append(dt/delta)
        import statistics
        return [{'route_id':k[0],'shape_id':k[1],'segment_index':k[2],'seconds_per_metre':statistics.median(values),'count':len(values),'training_end':training_end,'authorised':not self.policy.fixture_only,'provenance':'synthetic' if self.policy.fixture_only else 'permitted_upstream'} for k,values in groups.items()]
