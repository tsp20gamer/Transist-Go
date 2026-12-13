"""Extract representative verified source DBl shapes, never connect stops with invented lines."""
import collections,csv,hashlib,io,json,math,sys,zipfile
from pathlib import Path
zip_path=Path(sys.argv[1]); dst=Path(__file__).resolve().parents[1]/'src/archive'
cat=json.loads((dst/'catalog.json').read_text())
assert hashlib.sha256(zip_path.read_bytes()).hexdigest()==cat['provenance']['sha256']
patterns={p[0]:p for p in cat['patterns']}
def reduce(points, tolerance):
    keep={0,len(points)-1}; queue=[(0,len(points)-1)]; eps=tolerance*tolerance
    while queue:
        i,j=queue.pop(); x,y=points[i]; dx=points[j][0]-x;dy=points[j][1]-y;den=dx*dx+dy*dy
        at=-1; furthest=eps
        for k in range(i+1,j):
            ax=points[k][0]-x;ay=points[k][1]-y
            t=min(1,max(0,(ax*dx+ay*dy)/den)) if den else 0
            d=(ax-t*dx)**2+(ay-t*dy)**2
            if d>furthest: at=k;furthest=d
        if at>=0:keep.add(at);queue.extend([(i,at),(at,j)])
    return [points[i] for i in sorted(keep)]
def encode(points):
    last=(0,0); bits=[]
    for lon,lat in points:
        now=round(lat*1e5),round(lon*1e5)
        for a,b in zip(now,last):
            v=(a-b)<<1
            if v<0: v=~v
            while v>=32:bits.append(chr((32|(v&31))+63));v>>=5
            bits.append(chr(v+63))
        last=now
    return ''.join(bits)
with zipfile.ZipFile(zip_path) as z:
    def rows(name):
        with io.TextIOWrapper(z.open(name+'.txt'),encoding='utf-8-sig',newline='') as f:
            yield from csv.DictReader(f)
    trips={r['trip_id']:r['shape_id'] for r in rows('trips') if r['trip_id'] in patterns and r['shape_id']}
    chosen=set(trips.values())
    points=collections.defaultdict(list)
    for r in rows('shapes'):
        sid=r['shape_id']
        if sid in chosen:
            try:
                x,y=float(r['shape_pt_lon']),float(r['shape_pt_lat'])
                seq=int(r['shape_pt_sequence'])
            except (TypeError,ValueError):continue
            if 74<=x<=85 and 13<=y<=22: points[sid].append((seq,x,y))
    accepted={}; shapes={}
    for trip,sid in trips.items():
        raw=points[sid]
        if len(raw)<3:continue
        sort=sorted(raw)
        p=[(x,y) for _,x,y in sort]
        pat=patterns[trip]
        def stop(n):
            row=cat['stops'][pat[3][n]]
            return (row[3],row[2])
        if math.dist(p[0],stop(0))>0.012 or math.dist(p[-1],stop(-1))>0.012:continue
        if sid not in shapes:
            val=reduce(p,.00027)
            tol=.00027
            while len(val)>1200:tol*=1.35;val=reduce(p,tol)
            shapes[sid]=encode(val)
        accepted[trip]=[cat['routes'][pat[1]][0],sid]
    print(len(accepted),"trip shapes",len(shapes),"unique")
    (dst/'shapes.json').write_text(json.dumps({"trips":accepted,"lines":shapes},separators=(',',':'))+'\n')
