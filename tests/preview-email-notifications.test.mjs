import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../netlify/functions/preview-email-notifications.mjs';
const url='https://development--harmonious-marzipan-a98a6b.netlify.app/.netlify/functions/preview-email-notifications';
const request=(u=url,token='token')=>new Request(u,{method:'POST',headers:token?{Authorization:'Bearer '+token}:{}});
const env=key=>({get:name=>({SUPABASE_URL:'https://db.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',CREDITPILOT_RESEND_API_KEY:key})[name]});
const ok=data=>Response.json(data);
test('production and unauthenticated calls blocked before fetching',async()=>{
 const deny=()=>{throw Error('unexpected fetch')};
 assert.equal((await handle(request('https://mycreditpilotai.com/'),env('key'),deny)).status,404);
 assert.equal((await handle(request(url,''),env('key'),deny)).status,401);
});
test('missing email key does not claim queue',async()=>{
 const r=await handle(request(),env(),async u=>{assert.match(u,/auth\/v1\/user$/);return ok({id:'actor',email_confirmed_at:'date'});});
 assert.deepEqual(await r.json(),{mode:'preview',configured:false});
});
test('only server-claimed addresses receive fixed test messages with idempotency',async()=>{
 const calls=[];
 const r=await handle(request(),env('key'),async(u,o)=>{
  calls.push([u,o]);
  if(u.endsWith('/user'))return ok({id:'actor',email_confirmed_at:'date'});
  if(u.endsWith('_claim'))return ok([{id:'row',lease:'lease',kind:'customer_authorized',email:'owner@example.com'}]);
  if(u==='https://api.resend.com/emails')return ok({id:'provider'});
  return ok(null);
 });
 assert.equal((await r.json()).accepted,1);
 assert.deepEqual(JSON.parse(calls[1][1].body),{p_actor:'actor'});
 const body=JSON.parse(calls[2][1].body);
 assert.deepEqual(body.to,['owner@example.com']);assert.match(body.subject,/^\[TEST\]/);
 assert.match(body.text,/No real disputes or physical mailing/);
 assert.equal(calls[2][1].headers['Idempotency-Key'],'creditpilot-preview/row');
 assert.deepEqual(JSON.parse(calls[3][1].body),{p_id:'row',p_lease:'lease',p_provider_id:'provider',p_retry:true});
});
test('transient provider failure remains retryable and is not reported sent',async()=>{
 const r=await handle(request(),env('key'),async(u,o)=>{
  if(u.endsWith('/user'))return ok({id:'actor',email_confirmed_at:'date'});
  if(u.endsWith('_claim'))return ok([{id:'row',lease:'lease',kind:'draft_ready',email:'test@example.com'}]);
  if(u==='https://api.resend.com/emails')return new Response('',{status:429});
  assert.deepEqual(JSON.parse(o.body),{p_id:'row',p_lease:'lease',p_provider_id:null,p_retry:true});return ok(null);
 });
 assert.deepEqual(await r.json(),{mode:'preview',configured:true,accepted:0,unconfirmed:1});
});
