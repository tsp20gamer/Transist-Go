/** Only nonsecret configuration is bundled. No account, credentials, remote build service or dotenv. */
const fs=require('node:fs'),path=require('node:path'),{isIP}=require('node:net');
function configuration(env=process.env){
 const url=env.TRANSITGO_API_URL||'',local=env.TRANSITGO_LOCAL_HTTP==='1';
 if(url){const u=new URL(url),h=u.hostname;const privateHost=h==='localhost'||h==='127.0.0.1'||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h);
 if(u.username||u.password||u.search||u.hash||!u.pathname.replace(/\/$/,'').endsWith('/api/v1')||(u.protocol!=='https:'&&!(local&&u.protocol==='http:'&&privateHost)))throw Error('Backend must be credential-free HTTPS /api/v1. Local HTTP is an explicit debug-only option.');}
 if(env.TRANSITGO_DEMO_DEFAULT&&!['0','1'].includes(env.TRANSITGO_DEMO_DEFAULT))throw Error('Demo default must be 0 or 1.');
 const publicLiveUrl=(env.TRANSITGO_PUBLIC_LIVE_URL||'').trim().replace(/\/$/,'');
 if(publicLiveUrl&&!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(publicLiveUrl))throw Error('Public live URL must be the HTTPS Supabase project URL, without credentials.');
 const scheduleProject=(env.TRANSITGO_SCHEDULE_SUPABASE_URL||publicLiveUrl).trim().replace(/\/$/,'');
 if(scheduleProject&&!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(scheduleProject))throw Error('Supabase timetable configuration requires its HTTPS project URL, without credentials.');
 const scheduleCloudUrl=scheduleProject?scheduleProject+'/functions/v1/transitgo-schedule/api/v1':'';
 return {publicLiveUrl,scheduleCloudUrl,appVersion:'0.9.7',apiBaseUrl:url,demoDefault:env.TRANSITGO_DEMO_DEFAULT?env.TRANSITGO_DEMO_DEFAULT!=='0':!publicLiveUrl&&!scheduleCloudUrl,localDevelopment:local,benchmark:env.TRANSITGO_BENCHMARK==='1'};
}
module.exports={configuration};
if(require.main===module){fs.writeFileSync(path.resolve(__dirname,'../src/config/build.json'),JSON.stringify(configuration())+'\n');console.log('Nonsecret native build configuration written.');}
