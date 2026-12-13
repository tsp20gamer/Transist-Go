"""Bounded, single-process API protection. No location, token, query or IP logging."""
import asyncio
import hashlib
import json
import logging
import os
import secrets
import time
from collections import OrderedDict
from starlette.responses import JSONResponse

log = logging.getLogger('transitgo.requests')
MESSAGES = {400:('invalid_request','Invalid request.'),401:('unauthorized','Private evaluation requires its access token.'),403:('forbidden','Access is unavailable.'),404:('not_found','Requested transport information is unavailable.'),405:('method_not_allowed','Method not allowed.'),422:('invalid_input','Check the request parameters.'),429:('rate_limited','Too many requests. Please retry shortly.'),500:('internal_error','Transport information is temporarily unavailable.'),503:('service_busy','Service is busy. Please retry shortly.')}

def error_response(status, request_id, detail=None, headers=None):
    code,message=MESSAGES.get(status,('request_failed','Request could not be completed.'))
    return JSONResponse({'api_version':'1','error':{'code':code,'message':message,'request_id':request_id},'detail':detail or message},status_code=status,headers=headers)

class Budget:
    """Fixed-window admission, bounded IP keys; forwarded headers are never trusted."""
    def __init__(self, limit=180, routing_limit=15, capacity=4096, clock=time.monotonic):
        self.limit=limit;self.routing_limit=routing_limit;self.capacity=capacity;self.clock=clock;self.clients=OrderedDict()
    def allow(self, identity, routing=False):
        now=self.clock();window=int(now//60);key=hashlib.sha256(identity.encode()).digest()[:16]
        old=self.clients.pop(key,None)
        if not old or old[0]!=window:old=[window,0,0]
        old[1]+=1;old[2]+=int(routing);self.clients[key]=old
        while len(self.clients)>self.capacity:self.clients.popitem(last=False)
        return old[1]<=self.limit and old[2]<=self.routing_limit, max(1,60-int(now%60))

class Hardening:
    def __init__(self,app):
        self.app=app
        self.budget=Budget(int(os.getenv('TRANSITGO_RATE_LIMIT','180')),int(os.getenv('TRANSITGO_ROUTING_RATE_LIMIT','15')))
        self.routing_active=0;self.max_routing=2
    async def __call__(self,scope,receive,send):
        if scope['type']!='http':return await self.app(scope,receive,send)
        path=scope['path'];api=path.startswith('/api/') or path.startswith('/health');rid=secrets.token_hex(8);scope.setdefault('state',{})['request_id']=rid
        started=time.monotonic();status=500;response_started=False;routing=path in ('/api/v1/journeys','/api/planner/journeys')
        async def wrapped(message):
            nonlocal status,response_started
            if message['type']=='http.response.start':
                response_started=True;status=message['status'];h=message.setdefault('headers',[])
                secure={'x-request-id':rid,'x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin','permissions-policy':'geolocation=(self), camera=(), microphone=()','x-frame-options':'SAMEORIGIN','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"}
                if scope.get('scheme')=='https':secure['strict-transport-security']='max-age=31536000'
                headers=dict(scope.get('headers',[]));private=b'x-pilot-token' in headers
                static_api=path.startswith(('/api/v1/routes','/api/v1/search','/api/v1/trips','/api/v1/journeys/geometry')) or path in ('/api/v1/stops','/api/v1/config','/api/v1/capabilities') or (path.startswith('/api/v1/stops/') and not path.endswith(('/arrivals','/departures')) and path!='/api/v1/stops/nearby')
                if api:secure['cache-control']='public, max-age=60' if static_api and not private and status==200 else 'no-store'
                elif path.startswith('/assets/'):secure['cache-control']='public, max-age=31536000, immutable'
                else:secure['cache-control']='no-cache'
                h[:]=[(k,v) for k,v in h if k.decode().lower() not in secure]
                h.extend((k.encode(),v.encode()) for k,v in secure.items())
            await send(message)
        async def fail(code,headers=None):await error_response(code,rid,headers=headers)(scope,receive,wrapped)
        if api:
            if len(scope.get('query_string',b''))>2048 or len(path)>240:return await fail(422)
            allowed,retry=self.budget.allow((scope.get('client') or ('unknown',))[0],routing)
            if not allowed:return await fail(429,{'Retry-After':str(retry)})
            if scope['method'] not in ('GET','HEAD','OPTIONS'):return await fail(405)
            # Reject incompatible clients before doing expensive work.
            version=dict(scope.get('headers',[])).get(b'x-transitgo-api-version',b'1')
            if path.startswith('/api/v1/') and version!=b'1':return await fail(400)
            if routing and self.routing_active>=self.max_routing:return await fail(503,{'Retry-After':'2'})
        if routing:self.routing_active+=1
        try:await self.app(scope,receive,wrapped)
        except Exception:
            if not response_started:await fail(500)
            else:raise
        finally:
            if routing:self.routing_active-=1
            if api and os.getenv('TRANSITGO_REQUEST_LOGS','0')=='1':
                # Matched route templates omit stop IDs. Never record raw path/query/header values.
                route=getattr(scope.get('route'),'path','unmatched')
                log.info(json.dumps({'request_id':rid,'method':scope['method'],'route':route,'status':status,'duration_ms':round((time.monotonic()-started)*1000,2)},separators=(',',':')))
