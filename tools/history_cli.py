#!/usr/bin/env python3
"""Explicit local history ingestion/export. Disabled without a scoped permission record, except fixtures."""
import argparse,json,sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.intelligence.history import HistoryStore,RetentionPolicy
p=argparse.ArgumentParser(description=__doc__);p.add_argument('database');p.add_argument('--permission-config');p.add_argument('--fixture-only',action='store_true');p.add_argument('--input');p.add_argument('--export-gzip');p.add_argument('--purge',action='store_true');a=p.parse_args()
if a.fixture_only:policy=RetentionPolicy(enabled=True,retention_days=1,fixture_only=True)
elif a.permission_config:
 data=json.loads(Path(a.permission_config).read_text());policy=RetentionPolicy(enabled=True,permission_ref=data.get('permission_ref'),retention_days=data.get('retention_days',0),approved_retention_days=data.get('approved_retention_days',0),approved_fields=frozenset(data.get('approved_fields',[])))
else:policy=RetentionPolicy()
store=HistoryStore(a.database,policy)
if a.input:
 with open(a.input) as f:
  batch=[]
  for line in f:
   batch.append(json.loads(line))
   if len(batch)==1000:print(json.dumps(store.insert_batch(batch)));batch=[]
  if batch:print(json.dumps(store.insert_batch(batch)))
if a.purge:print(json.dumps({'purged':store.purge()}))
if a.export_gzip:store.export_gzip(a.export_gzip);print('Exported permitted vehicle observations.')
