"""Version 1 mobile/web contracts. OpenAPI is generated from these runtime schemas."""
from typing import Any,Literal
from pydantic import BaseModel,ConfigDict,Field

class Contract(BaseModel):
    model_config=ConfigDict(extra='allow')
class Envelope(Contract):
    api_version:Literal['1']='1'
    mode:Literal['schedule','private']
class Prediction(Contract):
    classification:Literal['scheduled','provider_predicted','transitgo_experimental','transitgo_validated','unavailable']
    prediction_id:str|None=None
    predicted_arrival:int|None=None
    generated_at:int
    source_gps_timestamp:int|None=None
    method:str|None=None
    vehicle_id:str|None=None
    route_id:str|None=None
    trip_id:str|None=None
    service_date:str|None=None
    stop_id:str
    stop_sequence:int|str|None=None
    eligibility:Literal['schedule_only','provider','experimental_only','validated','insufficient_evidence']
    reason:str
    uncertainty_range:None=None
    independently_validated:bool=False
    data_quality:list[str]=Field(default_factory=list)
class Arrival(Contract):
    trip_id:str
    route_id:str
    route:str
    stop_id:str
    service_date:str
    stop_sequence:str
    scheduled_arrival:int
    scheduled_departure:int
    provider_prediction:Prediction|None=None
    transitgo_estimate:Prediction|None=None
class ArrivalsResponse(Envelope):
    stop_id:str
    arrivals:list[Arrival]
    limitations:list[str]
class VehiclePosition(Contract):
    id:str
    lat:float|None
    lon:float|None
    timestamp:int|None
    speed:float|None=None
    bearing:float|None=None
    trip_id:str|None=None
    route_id:str|None=None
    service_date:str|None=None
class VehiclesResponse(Envelope):
    vehicles:list[VehiclePosition]
    next_cursor:int|None=None
class VehicleResponse(Envelope):
    vehicle:VehiclePosition
    analysis:dict[str,Any]|None=None
class Capabilities(Envelope):
    schedule_routing:bool=True
    live_positions:bool
    experimental_intelligence:bool
    experimental_public_recommendations:Literal[False]=False
    independently_validated_transitgo_predictions:Literal[False]=False
    persistent_history_enabled:bool
    passenger_location_history:Literal[False]=False
    metro:Literal[False]=False
    verified_walking:Literal[False]=False
    timezone:Literal['Asia/Kolkata']='Asia/Kolkata'
    contract_revision:Literal['1.2']='1.2'
    trip_stop_sequences:bool=True
    viewport_stops:bool=True
class IntelligenceStatus(Envelope):
    enabled:bool
    summary:dict[str,Any]
    validation:dict[str,Any]
    limitations:list[str]
class StopRecord(Contract):
    stop_id:str
    stop_name:str
    stop_lat:str
    stop_lon:str
class StopDetailResponse(Envelope):
    stop:StopRecord
class StopsResponse(Envelope):
    stops:list[StopRecord]
    next_cursor:int|None=None
    truncated:bool=False
class RoutesResponse(Envelope):
    routes:list[dict[str,Any]]
    next_cursor:int|None=None
class JourneyLeg(Contract):
    trip_id:str
    route_id:str
    route:str
    service_date:str
    from_sequence:int
    to_sequence:int
    departure:str
    arrival:str
    duration_seconds:int
    live:dict[str,Any]
    origin_stop:StopRecord=Field(alias="from")
    destination_stop:StopRecord=Field(alias="to")
    transitgo_estimate:Prediction|None=None
class JourneyItinerary(Contract):
    id:str
    legs:list[JourneyLeg]
    departure:str
    arrival:str
    duration_seconds:int
    in_vehicle_seconds:int
    initial_wait_seconds:int
    transfer_wait_seconds:int
    transfers:int
    walking_distance_m:None=None
    fare:None=None
    confidence:str
class JourneyResponse(Envelope):
    origin:StopRecord
    destination:StopRecord
    requested_at:str
    routing_mode:Literal['depart','arrive']
    itineraries:list[JourneyItinerary]
    limitations:list[str]
class SourceStatus(Envelope):
    sources:dict[str,Any]
    feed:dict[str,Any]
    permission_requirements:list[str]

class AppConfig(Envelope):
    timezone:str
    scope:str
    freshness_thresholds_seconds:list[int]
    polling:dict[str,Any]
    limits:dict[str,Any]
    experimental_passenger_predictions:Literal[False]=False
    map:dict[str,Any]
class SearchResponse(Envelope):
    items:list[dict[str,Any]]
    next_cursor:int|None=None
    truncated:bool=False
class DeparturesResponse(Envelope):
    stop_id:str
    departures:list[dict[str,Any]]
class RouteGeometryResponse(Envelope):
    route_id:str
    trip_id:str
    coordinates:list[list[float]]
    stops:list[dict[str,Any]]
    geometry_status:str

class TripResponse(Envelope):
    trip:dict[str,Any]
    stops:list[dict[str,Any]]
    coordinates:list[list[float]]
    next_cursor:int|None=None

class RouteTripsResponse(Envelope):
    route_id:str
    trips:list[dict]
    next_cursor:int|None=None
