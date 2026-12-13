export const allowedAsset = /^(catalog-(meta|routes|stops|patterns)|departures-[0-3][0-9a-f]|trips-[0-3][0-9a-f])$/;
export const maxBody = 820_000;

export async function readBytes(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("missing body");
  const chunks=[];
  let count=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if(done)break;
      count+=value.byteLength;
      if(count>limit)throw new Error("body too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const result=new Uint8Array(count);
  let n=0;
  for(const c of chunks){result.set(c,n);n+=c.byteLength;}
  return result;
}

export function json(data,status=200,cache="no-store",extra={}) {
  return Response.json(data,{status,headers:{"Cache-Control":cache,"X-Content-Type-Options":"nosniff",...extra}});
}
