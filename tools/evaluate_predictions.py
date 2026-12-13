#!/usr/bin/env python3
"""Evaluate independently observed, exactly matched arrivals; synthetic rows are rejected."""
import argparse,csv,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.intelligence.evaluation import evaluate
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--input');p.add_argument('--observations-csv');p.add_argument('--opportunities',type=int);p.add_argument('--training-end',type=int);p.add_argument('--evaluation-start',type=int);p.add_argument('--output',default='evidence/step05/prediction-accuracy.json');a=p.parse_args()
records=[json.loads(x) for x in Path(a.input).read_text().splitlines() if x.strip()] if a.input else []
if a.observations_csv:
 from datetime import datetime
 def num(value):
  try:return float(value) if value else None
  except ValueError:return None
 for r in csv.DictReader(Path(a.observations_csv).open()):
  common={'trip_id':r.get('captured_trip_id'),'service_date':r.get('captured_service_date'),'stop_id':r.get('stop_id'),'stop_sequence':r.get('captured_stop_sequence')}
  expected_registration=(r.get('prediction_vehicle') or '').strip().upper();actual_registration=(r.get('registration') or '').strip().upper()
  identity=r.get('captured_vehicle_id')
  try:arrival=datetime.fromisoformat(r.get('arrival','')).timestamp()
  except ValueError:arrival=None
  records.append({'provenance':r.get('provenance','unclassified'),'eligibility':'experimental_only' if r.get('prediction_source')=='transitgo_experimental' else 'provider','prediction':{**common,'vehicle_id':identity,'prediction_id':r.get('prediction_id'),'generated_at':num(r.get('prediction_generated_at')),'source_gps_timestamp':num(r.get('gps_observed_at')),'predicted_arrival':num(r.get('predicted_at'))},'actual':{**common,'vehicle_id':identity if expected_registration and expected_registration==actual_registration else None,'confirmed_same_call':r.get('confirmed_stop_call','').lower()=='true','arrival':arrival}})
result=evaluate(records,a.opportunities,a.training_end,a.evaluation_start);Path(a.output).parent.mkdir(parents=True,exist_ok=True);Path(a.output).write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2))
