import test from 'node:test';import assert from 'node:assert/strict';
import {createHandler,seal,unseal} from '../netlify/functions/idiq-stage-enrollment-run.mjs';
const env={SUPABASE_URL:'https://lbcnaofmoyazdgbdgqoh.supabase.co',SUPABASE_ANON_KEY:'fake-anon',SUPABASE_SECRET_KEY:'sb_secret_fake',IDIQ_STAGE_PARTNER_ID:'fake-partner',IDIQ_STAGE_PARTNER_SECRET:'fake-stage-secret'};
const fixture={Email:'test@example.invalid',FirstName:'Test',LastName:'Person',Ssn:'000000000',BirthDate:'01/01/1990',OfferCode:'STAGE',PlanCode:'STAGE',Street:'Test Road',City:'Test City',State:'CA',Zip:'00000'};
const src='https://development--harmonious-marzipan-a98a6b.netlify.app/api/idiq-stage-enrollment-run';
const res=(v,s=200)=>new Response(JSON.stringify(v),{status:s});
const req=(act='enroll',url=src)=>new Request(url,{method:'POST',headers:{Authorization:'Bearer session','Content-Type':'application/json'},body:JSON.stringify({action:act})});
function harness({owner=true,ack=true,providerError=false,secret=env.IDIQ_STAGE_PARTNER_SECRET,initial='ready'}={}){
 let state=initial,receipt=null,requests=[],actor;
 const handler=createHandler({env:k=>env[k],request:async(url,o)=>{
 requests.push(url); const path=new URL(url).pathname;
 if(path.endsWith('/auth/v1/user'))return res({id:'owner-actor',email_confirmed_at:'yes'});
 if(path.endsWith('/creditpilot_is_owner'))return res(owner);
 if(path.endsWith('/creditpilot_preview_onboarding_status'))return res(ack?[{version:'dev-2026-12-19-v1',acknowledged_at:'yes'}]:[]);
 if(path.endsWith('/creditpilot_stage_fixture_run')){
  const b=JSON.parse(o.body);actor=b.p_actor;assert.equal(actor,'owner-actor');assert.equal(o.headers.apikey,env.SUPABASE_SECRET_KEY);
  if(b.p_action==='claim'){if(state!=='ready')return res({state,claimed:false});state='claimed';return res({state,claimed:true});}
  if(b.p_action==='save'){assert.equal(state,'claimed');receipt=b.p_receipt;state='enrolled';}
  if(b.p_action==='uncertain')state='reconciliation_required';
  return res({state,fixture:state==='ready'?seal(fixture,secret,'fixture'):null,receipt});
 }
 assert.equal(new URL(url).hostname,'api-stage.identityiq.com');
 if(path.endsWith('/partner-token')||path.endsWith('/member-token'))return res({AccessToken:'mock-token',ExpiresIn:3600});
 if(path.endsWith('/enrollment/enroll')){const sent=JSON.parse(o.body);assert.deepEqual(sent,{...fixture,BypassBureauAuth:false});return providerError?res({error:'private error'},500):res({MembershipNo:'mock-member'});}
 if(path.endsWith('/member-status'))return res({MembershipNo:'mock-member'});
 if(path.endsWith('/metadata'))return res({ReportId:'mock-report'});
 if(path.endsWith('/credit-report'))return res({fictional:'report content not returned'});
 throw Error(path);
 }});
 return {requests,run:async(action='enroll',url=src,ctx={deploy:{context:'branch-deploy'}})=>{const r=await handler(req(action,url),ctx);return {status:r.status,body:await r.json()};},state:()=>state,receipt:()=>receipt};
}
test('encrypted fixture and receipt purpose binding',()=>{const s=seal(fixture,'secret','fixture');assert.deepEqual(unseal(s,'secret','fixture'),fixture);assert.throws(()=>unseal(s,'wrong','fixture'));assert.throws(()=>unseal(s,'secret','receipt'));});
test('verification and production deny before calls',async()=>{const h=harness();assert.equal((await h.run('enroll',src,{deploy:{context:'production'}})).status,404);assert.equal(h.requests.length,0);const u=harness({owner:false});assert.equal((await u.run()).status,403);assert.equal(u.requests.some(x=>x.includes('api-stage.identityiq')),false);const a=harness({ack:false});assert.equal((await a.run()).status,403);});
test('single test enrollment automatically stores encrypted receipt, duplicate prevented, subsequent tests use saved receipt',async()=>{const h=harness();assert.deepEqual((await h.run('status')).body,{code:'ready'});assert.deepEqual((await h.run()).body,{code:'enrolled'});assert.equal(unseal(h.receipt(),env.IDIQ_STAGE_PARTNER_SECRET,'receipt').membership,'mock-member');assert.equal((await h.run()).status,409);assert.equal(h.requests.filter(x=>x.endsWith('/enrollment/enroll')).length,1);assert.deepEqual((await h.run('check')).body,{code:'member_verified'});assert.deepEqual((await h.run('report')).body,{code:'report_json_received',memberToken:true,metadataConfirmed:true});assert.equal(h.requests.some(x=>/refresh|order|api\.identityiq/.test(x)),false);});
test('uncertain enrollment may never replay',async()=>{const h=harness({providerError:true});assert.deepEqual((await h.run()).body,{code:'reconciliation_required'});assert.equal(h.state(),'reconciliation_required');assert.equal((await h.run()).status,409);assert.equal(h.requests.filter(x=>x.endsWith('/enrollment/enroll')).length,1);});
test('secret mismatch fails before provider and does not claim',async()=>{const h=harness({secret:'wrong'});assert.equal((await h.run()).body.code,'fixture_decryption_failed');assert.equal(h.state(),'ready');assert.equal(h.requests.some(x=>x.includes('api-stage.identityiq')),false);});
