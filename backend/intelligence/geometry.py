"""Disk R-tree of shape blocks, mmap coordinates/progress. No inferred road paths."""
import json,math,sqlite3,threading
from itertools import groupby
from pathlib import Path
import numpy as np
from ..db import ROOT,DB,connect
from .gps import heading_delta

class GeometryIndex:
    def __init__(self,database=DB,directory=None):
        self.database=Path(database);self.directory=Path(directory or ROOT/'data/geometry-index')
        self.lock=threading.Lock();self.ready=False
    def load(self):
        with self.lock:
            if self.ready:return self
            self.directory.mkdir(parents=True,exist_ok=True)
            with connect(self.database) as db:version=db.execute("SELECT value FROM metadata WHERE key='sha256'").fetchone()[0]
            meta=self.directory/'metadata.json';array=self.directory/'points.npy';index=self.directory/'spatial.sqlite'
            if not meta.exists() or not array.exists() or not index.exists() or json.loads(meta.read_text()).get('dataset')!=version:
                with connect(self.database) as db:
                    shapes={};parts=[];blocks=[];offset=0
                    cursor=db.execute('SELECT shape_id,shape_pt_lon,shape_pt_lat FROM shapes ORDER BY shape_id,CAST(shape_pt_sequence AS INTEGER)')
                    for shape_id,group in groupby(cursor,key=lambda r:r[0]):
                        xy=np.array([(float(r[1]),float(r[2])) for r in group],dtype=np.float64)
                        if len(xy)<2 or not np.isfinite(xy).all() or (np.abs(xy[:,0])>180).any() or (np.abs(xy[:,1])>90).any():continue
                        lat=np.radians(xy[:,1]);dlon=np.radians(np.diff(xy[:,0]));dlat=np.diff(lat)
                        lengths=12742000*np.arcsin(np.minimum(1,np.sqrt(np.sin(dlat/2)**2+np.cos(lat[:-1])*np.cos(lat[1:])*np.sin(dlon/2)**2)))
                        points=np.column_stack((xy,np.r_[0,np.cumsum(lengths)]));parts.append(points)
                        shapes[shape_id]={'offset':offset,'count':len(xy),'length_m':float(points[-1,2])}
                        for start in range(0,len(xy)-1,16):
                            end=min(len(xy),start+17);chunk=xy[start:end]
                            blocks.append((len(blocks)+1,shape_id,start,end,float(chunk[:,0].min()),float(chunk[:,0].max()),float(chunk[:,1].min()),float(chunk[:,1].max())))
                        offset+=len(xy)
                np.save(self.directory/'points.tmp.npy',np.concatenate(parts) if parts else np.empty((0,3)))
                (self.directory/'points.tmp.npy').replace(array)
                temp=self.directory/'spatial.tmp.sqlite'
                if temp.exists():temp.unlink()
                with sqlite3.connect(temp) as db:
                    db.executescript('CREATE TABLE blocks(id INTEGER PRIMARY KEY,shape_id TEXT,start INTEGER,end INTEGER);CREATE VIRTUAL TABLE bounds USING rtree(id,minx,maxx,miny,maxy);')
                    db.executemany('INSERT INTO blocks VALUES(?,?,?,?)',[b[:4] for b in blocks])
                    db.executemany('INSERT INTO bounds VALUES(?,?,?,?,?)',[(b[0],*b[4:]) for b in blocks])
                with connect(self.database) as source, sqlite3.connect(temp) as target:
                    target.executescript('CREATE TABLE trip_windows(trip_id TEXT,route_id TEXT,service_id TEXT,shape_id TEXT,start_secs INTEGER,end_secs INTEGER);CREATE INDEX window_shape ON trip_windows(shape_id);')
                    target.executemany('INSERT INTO trip_windows VALUES(?,?,?,?,?,?)',source.execute('SELECT t.trip_id,t.route_id,t.service_id,t.shape_id,MIN(st.departure_secs),MAX(st.arrival_secs) FROM trips t JOIN stop_times st USING(trip_id) GROUP BY t.trip_id'))
                temp.replace(index);meta.write_text(json.dumps({'dataset':version,'shapes':shapes,'blocks':len(blocks),'points':offset}))
            self.metadata=json.loads(meta.read_text());self.points=np.load(array,mmap_mode='r',allow_pickle=False);self.index=index;self.ready=True
        return self
    def shape(self,shape_id):
        self.load();record=self.metadata['shapes'].get(shape_id)
        return self.points[record['offset']:record['offset']+record['count']] if record else np.empty((0,3))
    def project(self,shape_id,lon,lat):return project(self.shape(shape_id),lon,lat)
    def nearby(self,lon,lat,radius=350,limit=24):
        self.load();dy=radius/111320;dx=dy/max(.1,math.cos(math.radians(lat)))
        with sqlite3.connect(self.index) as db:
            records=db.execute('SELECT b.shape_id,b.start,b.end FROM bounds r JOIN blocks b USING(id) WHERE minx<=? AND maxx>=? AND miny<=? AND maxy>=? LIMIT 4001',(lon+dx,lon-dx,lat+dy,lat-dy)).fetchall()
        distances={}
        for sid,start,end in records[:4000]:
            p=project(self.shape(sid)[start:end],lon,lat,base_sequence=start)
            if p and p['distance_m']<=radius and (sid not in distances or p['distance_m']<distances[sid]['distance_m']):distances[sid]=p
        ordered=sorted(distances.items(),key=lambda x:x[1]['distance_m'])
        return ordered[:limit],len(records)>4000 or len(ordered)>limit

def project(points,lon,lat,base_sequence=0):
    if len(points)<2:return None
    scale=math.cos(math.radians(lat));xy=points[:,:2]
    a=xy[:-1];delta=xy[1:]-a;dx=delta[:,0]*scale;dy=delta[:,1]
    px=(lon-a[:,0])*scale;py=lat-a[:,1];norm=dx*dx+dy*dy
    fractions=np.clip(np.divide(px*dx+py*dy,norm,out=np.zeros(len(dx)),where=norm>0),0,1)
    d2=(px-fractions*dx)**2+(py-fractions*dy)**2
    i=int(np.argmin(d2));d=float(np.sqrt(d2[i])*111320)
    progress=points[:-1,2]+fractions*np.diff(points[:,2]);heading=float(np.degrees(np.arctan2(dx[i],dy[i]))%360)
    similar=(np.sqrt(d2)*111320<=d+15)&(np.abs(progress-progress[i])>250)
    return {'distance_m':round(d,2),'progress_m':round(float(progress[i]),2),'segment_index':i+base_sequence,'heading':heading,'ambiguous_geometry':bool(similar.any()),'projected_position':{'lon':float(a[i,0]+fractions[i]*delta[i,0]),'lat':float(a[i,1]+fractions[i]*delta[i,1]),'kind':'estimated_projection_not_gps'}}
