import assert from 'node:assert/strict';
import {test} from 'node:test';
import handler from '../functions/idiq-stage-mfe-viewer.mjs';
const HOST='https://development--harmonious-marzipan-a98a6b.netlify.app';
const API='https://api-stage.identityiq.com/pif-service/v1';
const baseEnv={SUPABASE_URL:'https://unit-test.invalid',SUPABASE_ANON_KEY:'fake-anon',
 IDIQ_STAGE_PARTNER_ID:'synthetic-partner-id',IDIQ_STAGE_PARTNER_SECRET:'synthetic-partner-secret',
 IDIQ_STAGE_TEST_MEMBERSHIP_NO:'FICTIONAL_TEST_MEMBER',IDIQ_STAGE_TEST_FIXTURE_CONFIRMED:'true'};
const request=(path='/api/idiq-stage-mfe-viewer',options={})=>new Request(HOST+path,{method:'POST',headers:{Authorization:'Bearer fake-owner-session'},...options});
function setup(overrides={}){
 const env={...baseEnv,...overrides.env};globalThis.Netlify={env:{get:k=>env[k]}};
 const calls=[];globalThis.fetch=async(url,opts)=>{
  calls.push({url,opts});
  if(url.endsWith('/auth/v1/user'))return Response.json(overrides.user??{email_confirmed_at:'2026-01-01'});
  if(url.endsWith('/creditpilot_is_owner'))return Response.json(overrides.owner??true);
  if(url.endsWith('/creditpilot_preview_onboarding_status'))return Response.json(overrides.agreement??[{version:'dev-2026-12-19-v1',acknowledged_at:'2026-01-01'}]);
  if(url===API+'/partner-token')return Response.json({AccessToken:'synthetic-partner-token',ExpiresIn:3600});
  if(url===API+'/member-token'){
   assert.equal(opts.headers.Authorization,'Bearer synthetic-partner-token');
   assert.equal(JSON.parse(opts.body).MembershipNo,'FICTIONAL_TEST_MEMBER');
   if(overrides.memberStatus)return new Response('{}',{status:overrides.memberStatus});
   return Response.json({AccessToken:overrides.memberToken??'synthetic.member.token',ExpiresIn:overrides.expiry??3600});
  }
  if(url===API+'/credit-report/metadata'){
   assert.equal(opts.method,'GET');
   assert.equal(opts.headers.Authorization,'Bearer '+(overrides.memberToken??'synthetic.member.token'));
   if(overrides.metadataStatus)return new Response('{}',{status:overrides.metadataStatus});
   return Response.json(overrides.metadata??{ReportId:'synthetic-report-not-returned'});
  }
  throw Error('Unexpected request '+url);
 };
 return calls;
}
async function expectCode(req,status,code){const result=await handler(req);assert.equal(result.status,status);assert.equal((await result.json()).code,code);return result;}
test('owner-only staging viewer safety and documented token chain',async t=>{
 await t.test('wrong host and non-POST fail before external calls',async()=>{
  const calls=setup();await expectCode(new Request('https://production.invalid/api/idiq-stage-mfe-viewer',{method:'POST'}),404,'not_found');
  await expectCode(new Request(HOST+'/api/idiq-stage-mfe-viewer'),405,'method_not_allowed');
  await expectCode(request('?member=arbitrary'),400,'invalid_request');
  await expectCode(request('/api/idiq-stage-mfe-viewer',{headers:{Authorization:'Bearer mock',Origin:'https://other.invalid'}}),403,'invalid_request');
  await expectCode(request('/api/idiq-stage-mfe-viewer',{headers:{}}),401,'login_required');
  assert.equal(calls.length,0);
 });
 await t.test('unverified customer and stale agreement are denied before IdentityIQ calls',async()=>{
  let calls=setup({user:{email_confirmed_at:null}});await expectCode(request(),401,'login_required');assert.equal(calls.length,1);
  calls=setup({owner:false});await expectCode(request(),403,'owner_required');assert.equal(calls.length,2);
  calls=setup({agreement:[{version:'old',acknowledged_at:'2026-01-01'}]});await expectCode(request(),403,'agreement_required');assert.equal(calls.length,3);
 });
 await t.test('missing confirmation prevents accessing provider',async()=>{
  const calls=setup({env:{IDIQ_STAGE_TEST_FIXTURE_CONFIRMED:'false'}});await expectCode(request(),503,'fixture_not_configured');assert.equal(calls.length,3);
 });
 await t.test('denied member and absent report do not create a viewer',async()=>{
  let calls=setup({memberStatus:403});await expectCode(request(),502,'provider_access_denied');assert.equal(calls.length,5);
  calls=setup({metadata:{ReportId:null}});await expectCode(request(),502,'report_unavailable');assert.equal(calls.length,6);
  calls=setup({metadataStatus:403});await expectCode(request(),502,'provider_access_denied');assert.equal(calls.length,6);
 });
 await t.test('viewer response contains only scoped member token and stage component',async()=>{
  const calls=setup();const r=await handler(request());assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/^text\/html/);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.equal(r.headers.get('X-Preview-Seconds'),'300');const html=await r.text();
  assert.match(html,/window\.IDIQ_CREDIT_REPORT_CONFIG=\{jwtToken:"synthetic\.member\.token"\}/);
  assert.match(html,/https:\/\/storage\.googleapis\.com\/idiq-micro-stage\/web-api\/idiq-credit-report\/index\.js/);
  assert.match(html,/<idiq-credit-report><\/idiq-credit-report>/);
  assert.match(html,/default-src 'none'/);assert.match(html,/frame-src 'none'/);
  for(const forbidden of ['synthetic-partner-token','synthetic-partner-secret','synthetic-partner-id','fake-owner-session','FICTIONAL_TEST_MEMBER','synthetic-report-not-returned','idiq-micro-prod','https://api.identityiq.com'])assert.ok(!html.includes(forbidden),forbidden);
  assert.deepEqual(calls.slice(3).map(c=>[c.url,c.opts.method]),[[API+'/partner-token','POST'],[API+'/member-token','POST'],[API+'/credit-report/metadata','GET']]);
 });
 await t.test('script-breaking characters in returned member token are safely escaped',async()=>{
  const malicious='synthetic</script><script>alert(1)</script>';
  setup({memberToken:malicious});const r=await handler(request());assert.equal(r.status,200);
  const html=await r.text();assert.ok(!html.includes(malicious));assert.match(html,/\\u003c\/script\\u003e/);
 });
});
