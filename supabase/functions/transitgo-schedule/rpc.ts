const root = Deno.env.get("SUPABASE_URL");
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const secret = (secretKeys ? JSON.parse(secretKeys).default : undefined) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

export async function rpc(name:string, params:Record<string,unknown>) {
  if(!root || !secret)throw new Error("not configured");
  const headers:Record<string,string>={"Content-Type":"application/json",apikey:secret};
  if(!secret.startsWith("sb_secret_"))headers.Authorization="Bearer "+secret;
  const result=await fetch(`${root}/rest/v1/rpc/${name}`,{method:"POST",headers,body:JSON.stringify(params),signal:AbortSignal.timeout(12_000),redirect:"error"});
  if(!result.ok)throw new Error("schedule database unavailable");
  return result.json();
}
