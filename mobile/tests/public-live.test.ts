import {publicConnection,publicPositions} from '../src/services/publicLive';
const url='https://abcdefghijklmnopqrst.supabase.co';
afterEach(()=>jest.restoreAllMocks());
test('uses only a valid HTTPS Supabase project',()=>{
  expect(publicConnection(url).endpoint).toBe(url+'/functions/v1/transitgo-live');
  for(const bad of ['http://abcdefghijklmnopqrst.supabase.co','https://abcdefghijklmnopqrst.supabase.co.evil.example','https://abcdefghijklmnopqrst.supabase.co/path','https://abcdefghijklmnopqrst.supabase.co?key=123'])
    expect(()=>publicConnection(bad)).toThrow('HTTPS');
});
test('sends no credentials and suppresses positions for a disabled feed',async()=>{
  const fetcher=jest.spyOn(global,'fetch').mockResolvedValue({ok:true,json:async()=>({enabled:false,truncated:false,feed_time:null,vehicles:[{id:'unexpected'}]})} as Response);
  expect(await publicPositions(publicConnection(url),'78,17,79,18')).toEqual({enabled:false,truncated:false,feed_time:null,vehicles:[]});
  expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
});
test('reports temporary service failure',async()=>{
  jest.spyOn(global,'fetch').mockResolvedValue({ok:false,status:429} as Response);
  await expect(publicPositions(publicConnection(url),'78,17,79,18')).rejects.toThrow('temporarily unavailable');
});
