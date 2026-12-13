import { rpc } from "./rpc.ts";
import { allowedAsset,json,maxBody,readBytes } from "./io.mjs";

Deno.serve(async (request:Request) => {
  if(request.method!=="POST")return json({error:"not found"},404);
  const token=request.headers.get("x-transitgo-seed-token")||"";
  if(!/^[0-9a-f]{64}$/.test(token))return json({error:"unauthorized"},401);
  if(Number(request.headers.get("content-length"))>maxBody)return json({error:"body too large"},413);
  try{
    const body=JSON.parse(new TextDecoder().decode(await readBytes(request,maxBody)));
    if(typeof body?.name!=="string"||!allowedAsset.test(body.name)||typeof body?.data!=="string"||body.data.length>800_000||body.data.length<28)
      return json({error:"invalid asset"},400);
    return (await rpc("transitgo_schedule_seed_asset",{asset_name:body.name,asset_base64:body.data,seed_token:token}))===true
      ?json({stored:body.name}):json({error:"seed not accepted"},403);
  }catch {return json({error:"seed unavailable or invalid"},400);}
});
