"""Labelled synthetic transport fixtures. No row below is real GPS or observed arrival."""
import json,sqlite3,time
from datetime import datetime
import pytest
from backend.db import IST
from backend.intelligence.gps import GPSProcessor,normalized_timestamp
from backend.intelligence.geometry import GeometryIndex
from backend.intelligence.matching import RouteMatcher
from backend.intelligence.eta import predict
from backend.intelligence.history import HistoryStore,RetentionPolicy,FIELDS
from backend.intelligence.evaluation import evaluate

NOW=int(datetime(2026,11,26,8,tzinfo=IST).timestamp())
def observation(t=NOW,lon=78.,**extra):return {'id':'synthetic-bus','timestamp':t,'lat':17.,'lon':lon,'speed':3.5,'bearing':90.,'route_id':'r','trip_id':'t','service_date':'20261126',**extra}

@pytest.fixture
def network(tmp_path):
 dbpath=tmp_path/'synthetic.sqlite'
 with sqlite3.connect(dbpath) as db:
  db.executescript('''CREATE TABLE metadata(key,value);INSERT INTO metadata VALUES('sha256','synthetic-intelligence');
  CREATE TABLE routes(route_id,route_short_name);INSERT INTO routes VALUES('r','FIXTURE');
  CREATE TABLE trips(trip_id,route_id,service_id,shape_id,direction_id);INSERT INTO trips VALUES('t','r','s','shape','0');
  CREATE TABLE calendar(service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday);INSERT INTO calendar VALUES('s','20260101','20310101','1','1','1','1','1','1','1');
  CREATE TABLE calendar_dates(service_id,date,exception_type);
  CREATE TABLE shapes(shape_id,shape_pt_lon,shape_pt_lat,shape_pt_sequence);
  CREATE TABLE stops(stop_id,stop_name,stop_lat,stop_lon);
  CREATE TABLE stop_times(trip_id,stop_id,stop_sequence,arrival_secs,departure_secs);
  INSERT INTO stops VALUES('A','Fixture A','17','78'),('B','Fixture B','17','78.005'),('C','Fixture C','17','78.01');
  INSERT INTO stop_times VALUES('t','A',1,28800,28800),('t','B',2,29100,29100),('t','C',3,29400,29400);
  ''')
  db.executemany('INSERT INTO shapes VALUES(?,?,?,?)',[('shape',78+i*.001,17.,i) for i in range(11)])
 g=GeometryIndex(dbpath,tmp_path/'geometry').load();return g,RouteMatcher(g)

def test_timestamp_normalization():
 assert normalized_timestamp(NOW*1000)==NOW
 assert normalized_timestamp(datetime.fromtimestamp(NOW,IST).isoformat())==NOW
 for v in [None,True,'not-a-time','NaN',-1,1.5,'2026-11-26T08:00:00']:assert normalized_timestamp(v) is None

def test_duplicate_order_noise_and_raw_positions():
 gps=GPSProcessor();raw=observation(speed=0)
 a=gps.process(raw,NOW);assert a['accepted'] and a['raw']==raw
 assert 'duplicate' in gps.process(raw,NOW)['quality_flags']
 assert 'out_of_order' in gps.process(observation(NOW-1),NOW)['quality_flags']
 assert 'timestamp_collision' in gps.process(observation(lon=78.1),NOW)['quality_flags']
 for dt,lon in [(30,78.00001),(60,77.99999)]:p=gps.process(observation(NOW+dt,lon,speed=0),NOW+dt)
 assert p['movement_status']=='stationary' and p['processed_position']['kind']=='estimated_median_display_only'
 assert p['raw']['lon']==77.99999 and p['processed_position']['used_for_predictions'] is False
 assert len(gps.history('synthetic-bus'))==3

def test_impossible_jump_invalid_coordinates_and_speed():
 g=GPSProcessor();g.process(observation(),NOW)
 p=g.process(observation(NOW+1,79.),NOW+1);assert not p['accepted'] and 'impossible_movement' in p['quality_flags']
 for extra in [{'lat':100},{'lon':float('nan')},{'timestamp':None}]:assert not g.process(observation(**extra),NOW)['valid']
 assert 'invalid_reported_speed' in g.process(observation(NOW+60,78.001,speed=80),NOW+60)['quality_flags']
 assert 'invalid_reported_heading' in g.process(observation(NOW+90,78.002,bearing=500),NOW+90)['quality_flags']

def test_source_route_assignment_guards(network):
 geo,m=network;gps=GPSProcessor()
 p=gps.process(observation(),NOW);a=m.associate(p,infer=False)
 assert a['association_method']=='source_confirmed' and a['public_recommendation_eligible'] is False
 for changes,reason in [({'route_id':'wrong'},'source_route_missing_or_mismatch'),({'service_date':None},'source_service_date_missing_or_invalid'),({'trip_id':'wrong'},'source_trip_not_in_dataset'),({'lat':18},'source_off_shape'),({'bearing':270},'source_heading_opposes_shape')]:
  p=GPSProcessor().process(observation(**changes),NOW);a=m.associate(p,infer=False)
  assert a['association_method']=='unknown' and reason in a['evidence']

def test_multiple_cues_inference_and_overlapping_routes(network):
 geo,m=network;gps=GPSProcessor()
 a=m.associate(gps.process(observation(trip_id=None,route_id=None),NOW),gps.history('synthetic-bus'))
 assert a['association_method']=='unknown' and a['candidates']  # Proximity alone is insufficient.
 p=gps.process(observation(NOW+30,78.001,trip_id=None,route_id=None),NOW+30)
 a=m.associate(p,gps.history('synthetic-bus'));assert a['association_method']=='experimental_inference' and a['score_kind']=='uncalibrated_heuristic'
 with sqlite3.connect(geo.index) as db:db.execute("INSERT INTO trip_windows VALUES('t2','other','s','shape',28800,29400)")
 m.windows.cache_clear()
 a=m.associate(p,gps.history('synthetic-bus'));assert a['ambiguous'] and a['association_method']=='unknown'
 assert {c['route_id'] for c in a['candidates']}=={'r','other'}

def test_progress_and_eta_abstention(network):
 geo,m=network;gps=GPSProcessor()
 for dt,lon in [(0,78.001),(30,78.002),(60,78.003)]:p=gps.process(observation(NOW+dt,lon),NOW+dt)
 a=m.associate(p,infer=False);trip=m.trip('t');stop=trip['stops'][-1]
 eta=predict(p,a,stop,gps.history('synthetic-bus'),geo,trip,NOW+60)
 assert eta['eligibility']=='experimental_only' and eta['classification']=='transitgo_experimental'
 assert NOW+200<eta['predicted_arrival']<NOW+400
 assert eta['uncertainty_range'] is None and not eta['independently_validated']
 assert a['projection']['progress_m']>300 and eta['remaining_distance_m']>600
 insufficient=predict(p,a,stop,gps.history('synthetic-bus')[:1],geo,trip,NOW+60)
 assert insufficient['predicted_arrival'] is None
 original_speed=p['raw']['speed'];p['raw']['speed']=0
 assert predict(p,a,stop,gps.history('synthetic-bus'),geo,trip,NOW+60)['predicted_arrival'] is None
 p['raw']['speed']=original_speed
 p['freshness']='STALE';assert predict(p,a,stop,gps.history('synthetic-bus'),geo,trip,NOW+200)['predicted_arrival'] is None
 p['freshness']='LIVE';p['movement_status']='stationary';assert predict(p,a,stop,gps.history('synthetic-bus'),geo,trip,NOW+60)['predicted_arrival'] is None
 p['movement_status']='moving';assert predict(p,a,trip['stops'][0],gps.history('synthetic-bus'),geo,trip,NOW+60)['predicted_arrival'] is None
 assert predict(p,{**a,'association_method':'experimental_inference'},stop,gps.history('synthetic-bus'),geo,trip,NOW+60)['predicted_arrival'] is None

def test_history_permissions_dedup_and_retention(tmp_path):
 path=tmp_path/'history.sqlite';store=HistoryStore(path)
 assert not path.exists()
 with pytest.raises(PermissionError):store.insert_batch([])
 with pytest.raises(PermissionError):HistoryStore(path,RetentionPolicy(enabled=True,retention_days=7))
 store=HistoryStore(path,RetentionPolicy(enabled=True,retention_days=1,fixture_only=True))
 raw={k:v for k,v in observation().items() if k in FIELDS};raw['provenance']='synthetic'
 assert store.insert_batch([raw,raw],NOW)['duplicates']==1
 assert store.insert_batch([{**raw,'quality_flags':['different']}],NOW)['duplicates']==1
 with pytest.raises(PermissionError):store.insert_batch([{**raw,'provenance':'permitted_upstream'}],NOW)
 with pytest.raises(ValueError):store.insert_batch([{**raw,'passenger_lat':17.}],NOW)
 assert store.purge(NOW+86401)==1
 with pytest.raises(ValueError):store.aggregate_segments(NOW,NOW)

def test_accuracy_framework_separates_synthetic_and_actual():
 identity={'vehicle_id':'test','trip_id':'test-trip','service_date':'20261126','stop_id':'S','stop_sequence':2}
 prediction={**identity,'prediction_id':'fixture-1','generated_at':NOW,'source_gps_timestamp':NOW-10,'predicted_arrival':NOW+360}
 actual={**identity,'arrival':NOW+300,'confirmed_same_call':True}
 fixture={'provenance':'synthetic','eligibility':'experimental_only','prediction':prediction,'actual':actual}
 assert evaluate([fixture])['metrics']['count']==0
 # This tests the evaluator's matching logic only, not a real-world accuracy claim.
 labelled={**fixture,'provenance':'independently_observed'}
 result=evaluate([labelled],opportunities=2,training_end=NOW-1,evaluation_start=NOW)
 assert result['metrics']['mae_seconds']==60 and result['prediction_coverage']==.5
 assert evaluate([{**labelled,'actual':{**actual,'stop_id':'wrong'}}])['metrics']['count']==0
 with pytest.raises(ValueError):evaluate([],training_end=NOW,evaluation_start=NOW)

def test_versioned_public_contracts_and_privacy():
 from fastapi.testclient import TestClient
 from backend.app import app
 with TestClient(app) as client:
  capabilities=client.get('/api/v1/capabilities').json()
  assert capabilities['api_version']=='1' and not capabilities['live_positions'] and not capabilities['persistent_history_enabled']
  assert client.get('/api/v1/vehicles').json()['vehicles']==[]
  assert client.get('/api/v1/vehicles/private-id').status_code==404
  status=client.get('/api/v1/intelligence/status').json();assert status['validation']['metrics']['mae_seconds'] is None
  x=client.get('/api/v1/stops/NUmq3A4e/arrivals').json();assert x['api_version']=='1' and all(a['transitgo_estimate'] is None and a['provider_prediction'] is None for a in x['arrivals'])
  assert client.get('/api/v1/routes?limit=1').json()['next_cursor']==1
  assert client.get('/api/v1/stops?q=HITEC%20City').json()['stops']
  paths=client.get('/openapi.json').json()['paths'];assert '/api/v1/journeys' in paths and '/api/v1/stops/{stop_id}/arrivals' in paths

def test_private_versioned_endpoints_require_access(monkeypatch):
 from fastapi.testclient import TestClient
 import backend.app as module
 monkeypatch.setattr(module,'PRIVATE',True);monkeypatch.setattr(module,'TOKEN','synthetic-private-test-token')
 with TestClient(module.app) as client:
  assert client.get('/api/v1/vehicles').status_code==401
  assert client.get('/api/v1/intelligence/status').status_code==401
  assert client.get('/api/v1/stops/NUmq3A4e/arrivals').status_code==401
  assert client.get('/api/v1/intelligence/status',headers={'X-Pilot-Token':'synthetic-private-test-token'}).status_code==200

def test_lease_only_cache_never_persists_gps(tmp_path):
 from backend.shared_cache import LeaseOnlyCache
 cache=LeaseOnlyCache(tmp_path/'coordination.sqlite');assert cache.acquire()
 cache.publish({'vehicles':{'sensitive':{'lat':17.,'lon':78.}},'updates':[{'private':'trip'}],'last_success':1000,'status':{'vehicles':1}},30)
 assert 'vehicles' not in cache.read() and 'updates' not in cache.read()
 with cache.connect() as db:
  raw=db.execute('SELECT payload FROM provider_state').fetchone()[0]
  assert 'sensitive' not in raw and 'lat' not in raw and 'private' not in raw

def test_geometry_order_inconsistency_rejected(network):
 geo,m=network
 with sqlite3.connect(geo.database) as db:db.execute("UPDATE stops SET stop_lon='78.009' WHERE stop_id='A'")
 m.trip.cache_clear();m.ordered_geometry.cache_clear()
 a=m.associate(GPSProcessor().process(observation(),NOW),infer=False)
 assert a['association_method']=='unknown' and 'source_stop_shape_order_inconsistent' in a['evidence']

def test_prediction_overlay_never_changes_scheduled_ranking():
 from backend.intelligence.journeys import attach_experimental
 plan={'min_transfer_seconds':120,'itineraries':[{'id':'one','arrival':'2026-11-26T09:00:00+05:30','legs':[{'trip_id':'a','service_date':'20261126','to_sequence':2,'to':{'stop_id':'X'},'arrival':'2026-11-26T08:10:00+05:30','live':{'predicted_arrival':NOW+900}},{'trip_id':'b','service_date':'20261126','to_sequence':2,'to':{'stop_id':'Y'},'departure':'2026-11-26T08:12:00+05:30'}]}]}
 class NoEstimates:
  def arrivals(self,*args):return []
 attach_experimental(plan,NoEstimates(),NOW)
 assert plan['itineraries'][0]['id']=='one' and plan['itineraries'][0]['arrival']=='2026-11-26T09:00:00+05:30'
 analysis=plan['itineraries'][0]['prediction_analysis'];assert not analysis['ranking_changed'] and analysis['transfer_risks'][0]['status']=='potential_missed_transfer'

def test_eta_expiration_and_public_versioned_journeys():
 from fastapi.testclient import TestClient
 from backend.app import app
 with TestClient(app) as client:
  result=client.get('/api/v1/journeys',params={'origin':'NZVBKXVQ','destination':'E7s4NexM','when':'2026-11-26T08:00:00+05:30'}).json()
  assert result['api_version']=='1' and result['mode']=='schedule' and result['routing_mode']=='depart'
  assert result['itineraries'] and all(l['transitgo_estimate'] is None for j in result['itineraries'] for l in j['legs'])

def test_trip_ambiguity_remains_explicit_even_for_one_route(network):
 geo,m=network
 with sqlite3.connect(geo.index) as db:db.execute("INSERT INTO trip_windows VALUES('another','r','s','shape',28800,29400)")
 m.windows.cache_clear();gps=GPSProcessor();gps.process(observation(trip_id=None,route_id=None),NOW)
 p=gps.process(observation(NOW+30,78.001,trip_id=None,route_id=None),NOW+30)
 a=m.associate(p,gps.history('synthetic-bus'))
 assert a['association_method']=='experimental_inference' and a['inference_scope']=='route_only'
 assert a['trip_ambiguous'] and a['ambiguous'] and a['trip'] is None

def test_concurrent_request_scoped_sqlite_connections():
 from concurrent.futures import ThreadPoolExecutor
 from fastapi.testclient import TestClient
 from backend.app import app
 with TestClient(app) as client:
  def read_status(i):
   response=client.get('/api/status');assert response.status_code==200
   assert response.json()['routes']==7881
   return response.status_code
  with ThreadPoolExecutor(max_workers=12) as pool:assert list(pool.map(read_status,range(36)))==[200]*36
