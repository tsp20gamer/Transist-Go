"""Future authorised sources. No credentials, accounts or network calls are configured."""
from typing import Protocol
class AuthorisedSource(Protocol):
    permission_reference:str
    attribution:str
    async def health(self)->dict:...
## Dormant compatibility protocols only; excluded from the active bus-only roadmap.
class MetroDatasetProvider(AuthorisedSource,Protocol):
    def gtfs_archive(self)->str:...
class PedestrianTransferProvider(AuthorisedSource,Protocol):
    def verified_connections(self,stop_ids:list[str])->list[dict]:...
class OperatorTrackingProvider(AuthorisedSource,Protocol):
    async def positions(self)->list[dict]:...
    async def trip_assignments(self)->list[dict]:...
SOURCE_REQUIREMENTS={
 'tgsrtc':{'state':'operator_authorisation_pending','source':'https://www.tgsrtc.telangana.gov.in/open-data','required':['Operator-authorised tracking/assignment interface','Fleet scope and publication/derived ETA rights','Explicit retention/export terms','Static GTFS terms do not grant private fleet access']},
 'mappls':{'state':'fleet_project_authorisation_pending','source':'https://github.com/mappls-api/mappls-intouch-rest-apis','required':['TransitGo-owned client credentials from an authorised project','Assigned fleet assets and enabled endpoints','Separate service contract, polling/webhook limits and display rights','No reuse of Gamyam/private app credentials']},
 'reclaim':{'state':'public_live_reuse_and_history_permission_unresolved','source':'https://api.reclaim.city/docs/','required':['Written display, derived ETA, caching, retention and redistribution scope','Shared poller respecting 15–30 second documented guidance; TransitGo floor 30s','No persistent live collection by default','Public website remains schedule-only']}
}
