import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const {PGlite}=await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
test("disabled gate, anonymous read vs. protected write, freshness, snapshot replacement and expiry",async()=>{
  const db=new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(fs.readFileSync(new URL("../migrations/20261202000100_transitgo_live.sql",import.meta.url),"utf8"));
  await assert.rejects(db.exec("set role anon; select * from public.transitgo_latest_snapshot;"),/permission denied/);
  await assert.rejects(db.exec("set role authenticated; select public.transitgo_purge_expired();"),/permission denied/);
  await assert.rejects(db.exec("set role anon; select public.transitgo_read_latest(78,17,79,18);"),/permission denied/);
  await assert.rejects(db.exec("set role anon; select public.transitgo_replace_latest(1,'[]');"),/permission denied/);
  await db.exec("reset role;");
  const wrong="B".repeat(43),cron="C".repeat(43);
  await db.exec("set role service_role;");
  const now=Math.floor(Date.now()/1000), app="https://fake.supabase.co/functions/v1/transitgo-live";
  const env={SUPABASE_URL:"https://fake.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"synthetic",TRANSITGO_CRON_KEY:cron};
  let handler, databaseReads=0, upstream=0, latest={header:{gtfsRealtimeVersion:"2.0",incrementality:"FULL_DATASET",timestamp:now},entity:[
    {vehicle:{position:{latitude:17.4,longitude:78.45,speed:4},vehicle:{id:"synthetic-1",licensePlate:"SYN-NOT-STORED"},timestamp:now}},
    {vehicle:{position:{latitude:17.4,longitude:78.55},vehicle:{id:"synthetic-2"},timestamp:now-180}},
    {vehicle:{position:{latitude:18.4,longitude:78.55},vehicle:{id:"synthetic-3"},timestamp:now}},
  ]};
  const realFetch=globalThis.fetch;
  globalThis.Deno={env:{get:k=>env[k]},serve:h=>{handler=h;}};
  globalThis.fetch=async(url,init)=>{
    if(String(url).startsWith("https://maps.reclaim.city/")){upstream++;return Response.json(latest);}
    assert.equal(init.headers.apikey,"synthetic");
    const name=String(url).split("/").pop(), params=JSON.parse(init.body);
    if(name==="transitgo_purge_expired"){await db.exec("select public.transitgo_purge_expired()");return new Response(null,{status:204});}
    if(name==="transitgo_replace_latest"){
      await db.query("select public.transitgo_replace_latest($1,$2)",[params.feed_stamp,JSON.stringify(params.positions)]);
      return new Response(null,{status:204});
    }
    databaseReads++;
    const {west,south,east,north}=params;
    const data=await db.query("select public.transitgo_read_latest($1,$2,$3,$4) as payload",[west,south,east,north]);
    return Response.json(data.rows[0].payload);
  };
  try{
    await import("../functions/transitgo-live/index.ts");
    const read=(bbox="78,17,79,18")=>handler(new Request(app+"?bbox="+bbox));
    const write=(key)=>handler(new Request(app+"/ingest",{method:"POST",headers:key?{"x-transitgo-cron-key":key}:{}}));
    assert.equal((await read("10,30,5,20")).status,400);
    assert.equal((await write()).status,401);
    assert.equal((await write(wrong)).status,401);
    assert.equal((await write(cron)).status,503);
    assert.equal(upstream,0);
    assert.deepEqual(await (await read()).json(),{feed_time:null,vehicles:[],truncated:false,enabled:false});
    assert.equal(databaseReads,0);
    env.TRANSITGO_PUBLIC_FEED_ENABLED="true";
    assert.equal((await write(cron)).status,200);
    const pins=await (await read()).json();
    assert.equal(pins.vehicles.length,1);
    assert.match(pins.vehicles[0].id,/^bus-[a-f0-9]{24}$/);
    assert.ok(!JSON.stringify(pins).includes("synthetic-1"));
    assert.ok(!JSON.stringify(pins).includes("SYN-NOT-STORED"));
    assert.equal((await write()).status,401);
    assert.equal(upstream,1);
    latest={header:{...latest.header,timestamp:now-1},entity:[]};
    assert.equal((await write(cron)).status,200);
    assert.equal((await (await read()).json()).vehicles.length,1);
    await db.query("update public.transitgo_latest_snapshot set observed_at=$1",[now-180]);
    assert.equal((await (await read()).json()).feed_time,null);
    env.TRANSITGO_PUBLIC_FEED_ENABLED="false";
    await write(cron);
    assert.equal((await db.query("select count(*)::int as count from public.transitgo_latest_snapshot")).rows[0].count,0);
  } finally {globalThis.fetch=realFetch;delete globalThis.Deno;await db.close();}
});
