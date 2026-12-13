"""Actual-arrival matching and chronological evaluation; fixtures never become ground truth."""
import math,statistics
from collections import defaultdict

def evaluate(records,opportunities=None,training_end=None,evaluation_start=None):
    if training_end is not None and (evaluation_start is None or training_end>=evaluation_start):raise ValueError('Separate training and evaluation periods.')
    groups=defaultdict(list);rejected=defaultdict(int);seen=set();generated=0
    for record in records:
        if record.get('provenance')!='independently_observed':rejected['not_real_independent_ground_truth']+=1;continue
        if record.get('eligibility') not in ['experimental_only','validated','provider']:rejected['not_generated']+=1;continue
        prediction=record.get('prediction',{});actual=record.get('actual',{})
        identity=prediction.get('prediction_id')
        if not identity or identity in seen:rejected['duplicate_or_missing_prediction_id']+=1;continue
        seen.add(identity);generated+=1
        keys=['vehicle_id','trip_id','service_date','stop_id','stop_sequence']
        if not actual.get('confirmed_same_call') or not all(prediction.get(k) is not None and str(prediction[k])==str(actual.get(k)) for k in keys):rejected['unmatched_actual_call']+=1;continue
        values=[prediction.get('generated_at'),prediction.get('predicted_arrival'),prediction.get('source_gps_timestamp'),actual.get('arrival')]
        if not all(isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) for x in values):rejected['invalid_time']+=1;continue
        generation,estimate,gps,arrival=values
        if gps>generation or generation>arrival or estimate<generation:rejected['chronology_or_leakage']+=1;continue
        if evaluation_start is not None and generation<evaluation_start:rejected['before_evaluation_period']+=1;continue
        error=estimate-arrival;horizon=estimate-generation
        groups['all'].append(error);groups['0_to_5_minutes' if horizon<=300 else '5_to_15_minutes' if horizon<=900 else 'over_15_minutes'].append(error)
    def metrics(errors):
        if not errors:return {'count':0,'mae_seconds':None,'median_absolute_error_seconds':None,'rmse_seconds':None,'within_two_minutes_pct':None,'within_five_minutes_pct':None}
        absolute=[abs(e) for e in errors]
        return {'count':len(errors),'mae_seconds':statistics.mean(absolute),'median_absolute_error_seconds':statistics.median(absolute),'rmse_seconds':math.sqrt(statistics.mean(e*e for e in errors)),'within_two_minutes_pct':100*sum(e<=120 for e in absolute)/len(errors),'within_five_minutes_pct':100*sum(e<=300 for e in absolute)/len(errors)}
    return {'ground_truth':'independently_observed_only','metrics':metrics(groups['all']),'by_prediction_horizon':{k:metrics(v) for k,v in groups.items() if k!='all'},'rejected':dict(rejected),'prediction_coverage':generated/opportunities if opportunities and generated<=opportunities else None,'coverage_denominator':opportunities,'validation_status':'evaluation_sample_only_not_model_validation' if groups['all'] else 'no_independent_ground_truth','training_end':training_end,'evaluation_start':evaluation_start}
