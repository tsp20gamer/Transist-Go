"""Single-worker deployment boot; reproducible static data only, never live history."""
import os,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0,str(root))
if os.getenv('TRANSITGO_MODE','schedule')!='schedule':
    raise SystemExit('This public deployment template is schedule-only. A private pilot needs a separately approved, authenticated configuration.')
os.environ['TRANSITGO_DB_READ_ONLY']='0'
from backend.db import DB,import_gtfs
if not DB.exists():import_gtfs(root/'seeds/tgsrtc.zip',DB)
subprocess.run([sys.executable,'tools/optimize_static.py'],check=True)
subprocess.run([sys.executable,'tools/build_routing_index.py'],check=True)
os.environ['TRANSITGO_DB_READ_ONLY']='1'
os.execv(sys.executable,[sys.executable,'-m','uvicorn','backend.app:app','--host','0.0.0.0','--port','3000','--workers','1','--no-access-log','--no-proxy-headers','--limit-concurrency','32'])
