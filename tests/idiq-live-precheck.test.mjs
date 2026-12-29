import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../netlify/functions/idiq-live-precheck.mjs';
const host='example.com';
const context={deploy:{context:'production'}};
const env={
 IDIQ_PRODUCTION_HOST:host,IDIQ_LIVE_PRECHECK_APPROVED:'true',
 SUPABASE_URL:'https://db.example.com',SUPABASE_ANON_KEY:'mock-anon',
 IDIQ_LIVE_OWNER_USER_ID:'mock-owner',IDIQ_PROD_PARTNER_ID:'mock-partner',
 IDIQ_PROD_PARTNER_SECRET:'mock-secret',IDIQ_LIVE_OWNER_MEMBERSHIP_NO:'mock-member',
 IDIQ_LIVE_OWNER_AUTHORIZATION_CONFIRMED:'true'
};
const request=(over={})=>new Request('https://'+host+'/api/idiq-live-precheck',{method:'POST',headers:{Authorization:'Bearer mock-session'},...over});
function setup({over={},overrideResponse={},user='mock-owner',owner=true}={}){
 const calls=[];
 const mock=async(url,init)=>{
  calls.push({url,method:init.method??'GET',headers:init.headers,body:init.body});
  const path=new URL(url).pathname;
  if(Object.hasOwn(overrideResponse,path))return overrideResponse[path]();
  const json=x=>Response.json(x);
  switch(path){
   case '/auth/v1/user':return json({id:user,email_confirmed_at:'2000-01-01'});
   case '/rest/v1/rpc/creditpilot_is_owner':return json(owner);
   case '/pif-service/v1/partner-token':return json({AccessToken:'mock-partner-token',ExpiresIn:3600});
   case '/pif-service/v1/member-token':return json({AccessToken:'mock-member-token',ExpiresIn:3600});
   case '/pif-service/v1/credit-report/metadata':return json({ReportId:'mock-private-report-id',Private:'mock-sensitive'});
   default:throw Error('unexpected path '+path);
  }
 };
 const handler=createHandler({getEnv:k=>({...env,...over})[k],request:mock});
 return {handler,calls};
}
async function check(h,status,code,req=request(),ctx=context){
 const r=await h(req,ctx);
 assert.equal(r.status,status);
 assert.deepEqual(await r.json(),{code});
 assert.match(r.headers.get('cache-control'),/no-store/);
}
test('happy path returns only a coarse report-availability state',async()=>{
 const {handler,calls}=setup();
 await check(handler,200,'existing_report_metadata_available');
 assert.deepEqual(calls.map(x=>x.method+' '+new URL(x.url).pathname),[
  'GET /auth/v1/user','POST /rest/v1/rpc/creditpilot_is_owner','POST /pif-service/v1/partner-token',
  'POST /pif-service/v1/member-token','GET /pif-service/v1/credit-report/metadata']);
 assert.deepEqual(JSON.parse(calls[3].body),{MembershipNo:'mock-member'});
 assert.equal(calls[3].headers.Authorization,'Bearer mock-partner-token');
 assert.equal(calls[4].headers.Authorization,'Bearer mock-member-token');
});
test('branch deploys cannot access production',async()=>{
 const {handler,calls}=setup();
 await check(handler,404,'not_available',request(),{deploy:{context:'branch-deploy'}});
 assert.equal(calls.length,0);
});
test('host mismatch denied before any calls',async()=>{
 const {handler,calls}=setup();
 await check(handler,404,'not_available',new Request('https://other.example.com/api/idiq-live-precheck',{method:'POST'}));
 assert.equal(calls.length,0);
});
test('explicit production approval required',async()=>{
 const {handler,calls}=setup({over:{IDIQ_LIVE_PRECHECK_APPROVED:'false'}});
 await check(handler,503,'not_enabled');assert.equal(calls.length,0);
});
test('caller cannot submit arbitrary member number',async()=>{
 const {handler,calls}=setup();
 await check(handler,400,'invalid_request',request({body:'{"member":"another"}'}));assert.equal(calls.length,0);
});
test('non-mapped owner is denied',async()=>{
 const {handler,calls}=setup({user:'other-owner'});
 await check(handler,403,'owner_required');assert.equal(calls.length,1);
});
test('customer and revoked owner role denied',async()=>{
 const {handler,calls}=setup({owner:false});
 await check(handler,403,'owner_required');assert.equal(calls.length,2);
});
test('authorization confirmation required; preview acceptance not sufficient',async()=>{
 const {handler,calls}=setup({over:{IDIQ_LIVE_OWNER_AUTHORIZATION_CONFIRMED:'false'}});
 await check(handler,503,'not_configured');assert.equal(calls.length,2);
});
test('provider denial is fail-closed, not an automatic retry or other-account lookup',async()=>{
 const {handler,calls}=setup({overrideResponse:{'/pif-service/v1/member-token':()=>Response.json({private:'mock-sensitive'},{status:403})}});
 await check(handler,502,'provider_access_denied');assert.equal(calls.length,4);
});
test('no report on file does not order a report',async()=>{
 const {handler,calls}=setup({overrideResponse:{'/pif-service/v1/credit-report/metadata':()=>Response.json({ReportId:null})}});
 await check(handler,200,'no_report_on_file');assert.equal(calls.length,5);
});
test('malformed response does not claim connection',async()=>{
 const {handler}=setup({overrideResponse:{'/pif-service/v1/credit-report/metadata':()=>Response.json({foo:'mock-sensitive'})}});
 await check(handler,502,'unexpected_response');
});
test('redirect attempts not followed',async()=>{
 const {handler}=setup({overrideResponse:{'/pif-service/v1/member-token':()=>new Response('',{status:302,headers:{Location:'https://bad.example.com'}})}});
 await check(handler,502,'provider_unavailable');
});
