#!/usr/bin/env python3
"""Deterministic OpenAPI + dependency-free TypeScript schema export for web/native clients."""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.app import app
root=Path(__file__).resolve().parents[1];schema=app.openapi()
(root/'docs/openapi-v1.json').write_text(json.dumps(schema,indent=2))
def ts(s):
 if '$ref' in s:return s['$ref'].split('/')[-1]
 if 'const' in s:return json.dumps(s['const'])
 if 'enum' in s:return ' | '.join(json.dumps(x) for x in s['enum'])
 if 'anyOf' in s:return '('+' | '.join(ts(x) for x in s['anyOf'])+')'
 kind=s.get('type')
 if kind=='array':return '('+ts(s.get('items',{}))+')[]'
 if kind=='object' or 'properties' in s:
  props=s.get('properties',{});required=s.get('required',[])
  return '{ '+ '; '.join(json.dumps(k)+('' if k in required else '?')+': '+ts(v) for k,v in props.items())+ ('; [key: string]: unknown' if props and s.get('additionalProperties') is True else '')+' }' if props else 'Record<string, '+(ts(s['additionalProperties']) if isinstance(s.get('additionalProperties'),dict) else 'unknown')+'>'
 return {'string':'string','number':'number','integer':'number','boolean':'boolean','null':'null'}.get(kind,'unknown')
lines=['// Generated from FastAPI OpenAPI. No React, browser, map or GTFS runtime dependencies.','// Regenerate with python tools/export_contracts.py.']
for name,definition in schema.get('components',{}).get('schemas',{}).items():lines.append(f'export type {name} = {ts(definition)};')
target=root/'frontend/src/contracts';target.mkdir(exist_ok=True)
(target/'api-v1.generated.ts').write_text('\n'.join(lines)+'\n')
(root/'shared/contracts.ts').write_text('\n'.join(lines)+'\n')
print('Exported OpenAPI and platform-independent TypeScript contracts.')
