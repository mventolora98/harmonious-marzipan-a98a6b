import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemberReadinessProbe} from '../netlify/lib/idiq-member-readiness.mjs';

const actor='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const link={userId:actor,environment:'stage',partnerId:'fictional-partner',effortCode:'fictional-effort',
  membershipNo:'fictional-member',state:'authorized',bindingVersion:'v1'};
const paths=['/partner-token','/member-token','/enrollment/member-status','/credit-report/metadata','/credit-report'];
function fixture(options={}) {
  let lookups=0;
  const calls=[];
  const probe=createMemberReadinessProbe({
    environment:options.environment??'stage',partnerId:link.partnerId,effortCode:link.effortCode,
    partnerSecret:'mock-only-secret',
    resolveAuthorizedLink:async (arg)=>{
      assert.equal(arg.verifiedActorId,actor); assert.equal(arg.purpose,'existing_report_probe');
      lookups++; return options.resolve?options.resolve(lookups):{...link,environment:options.environment??'stage'};
    },
    request:async (url,init)=>{
      const base=options.environment==='production'?'https://api.identityiq.com/pif-service/v1':'https://api-stage.identityiq.com/pif-service/v1';
      assert.ok(url.startsWith(base)); const path=url.slice(base.length); calls.push(path);
      assert.equal(init.redirect,'error'); assert.equal(init.cache,'no-store');
      assert.ok(init.signal instanceof AbortSignal);
      const index=paths.indexOf(path); assert.ok(index>=0,'unexpected endpoint');
      assert.equal(init.method,index<2?'POST':'GET');
      if(index===0) assert.deepEqual(JSON.parse(init.body),{PartnerId:link.partnerId,PartnerSecret:'mock-only-secret'});
      if(index===1) { assert.deepEqual(JSON.parse(init.body),{MembershipNo:link.membershipNo}); assert.equal(init.headers.Authorization,'Bearer fake-pt'); }
      if(index>1) {assert.equal(init.body,undefined);assert.equal(init.headers.Authorization,'Bearer fake-mt');}
      if(options.responses && Object.hasOwn(options.responses,path)){
        const v=options.responses[path]; return typeof v==='function'?v():Response.json(v);
      }
      return Response.json([{AccessToken:'fake-pt',ExpiresIn:3600},{AccessToken:'fake-mt',ExpiresIn:3600},
        {MembershipNo:link.membershipNo,EffortCode:link.effortCode,CurrentStatus:'Active'},
        {ReportId:'mock-private-report-id'},JSON.stringify({fictionalAccount:'private-mock-data'})][index]);
    }
  });
  return {run:(id=actor)=>probe({verifiedActorId:id}),calls};
}
test('read-only existing report from wrapped JSON, result contains no identifying data',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{code:'existing_report_json_received',bureau:'TransUnion'});
  assert.deepEqual(f.calls,paths);
});
test('production routing also tested using fake transport only',async()=>{
  const f=fixture({environment:'production'});assert.equal((await f.run()).code,'existing_report_json_received');assert.deepEqual(f.calls,paths);
});
test('invalid actor and missing link send no requests',async()=>{
  const f=fixture({resolve:()=>null});assert.equal((await f.run('')).code,'login_required');assert.equal((await f.run()).code,'link_not_authorized');assert.deepEqual(f.calls,[]);
});
for(const [name,change] of Object.entries({otherAccount:{userId:other},wrongEnvironment:{environment:'production'},wrongPartner:{partnerId:'wrong'},wrongEffort:{effortCode:'wrong'},revoked:{state:'revoked'},invalidMembership:{membershipNo:'bad number'},noVersion:{bindingVersion:''}})){
  test(name+' link rejected before retrieval',async()=>{const f=fixture({resolve:()=>({...link,...change})});assert.equal((await f.run()).code,'link_not_authorized');assert.deepEqual(f.calls,[]);});
}
test('resolver exception fails closed without exposing details',async()=>{const f=fixture({resolve:()=>{throw Error('private');}});assert.deepEqual(await f.run(),{code:'authorization_unavailable'});assert.deepEqual(f.calls,[]);});
for(const [n,change] of [[2,{state:'revoked'}],[3,{membershipNo:'another-member'}],[4,{bindingVersion:'v2'}],[5,{state:'revoked'}],[6,{state:'revoked'}]]){
  test('detects authorization change at checkpoint '+n,async()=>{const f=fixture({resolve:i=>i>=n?{...link,...change}:link});assert.equal((await f.run()).code,'link_not_authorized');assert.deepEqual(f.calls,paths.slice(0,n-1));});
}
for(const [name,change,code] of [['wrong member',{MembershipNo:'wrong'},'member_status_unverified'],['wrong effort',{EffortCode:'wrong'},'member_status_unverified'],['cancelled',{CurrentStatus:'Cancelled'},'member_not_active']]){
  test(name+' stops before report metadata',async()=>{const f=fixture({responses:{[paths[2]]:{MembershipNo:link.membershipNo,EffortCode:link.effortCode,CurrentStatus:'Active',...change}}});assert.equal((await f.run()).code,code);assert.deepEqual(f.calls,paths.slice(0,3));});
}
test('null ReportId avoids report call',async()=>{const f=fixture({responses:{[paths[3]]:{ReportId:null}}});assert.equal((await f.run()).code,'no_report_on_file');assert.deepEqual(f.calls,paths.slice(0,4));});
test('unknown response fields not treated as no report',async()=>{const f=fixture({responses:{[paths[3]]:{SomeField:'unknown'}}});assert.equal((await f.run()).code,'unexpected_response');assert.deepEqual(f.calls,paths.slice(0,4));});
for(const path of paths){
  test('403 at '+path+' stops, no retry or order',async()=>{const f=fixture({responses:{[path]:()=>Response.json({error:'private'},{status:403})}});assert.equal((await f.run()).code,path===paths[0]?'partner_rejected':'provider_access_denied');assert.deepEqual(f.calls,paths.slice(0,paths.indexOf(path)+1));});
}
for(const value of [null,[],{},'not JSON',{error:'sensitive'}, {Success:false}, {x:'x'.repeat(4*1024*1024)}]){
  test('malformed or oversized report fails closed ('+ (typeof value==='string'?'string':Array.isArray(value)?'array':value===null?'null':Object.keys(value).join(','))+')',async()=>{const f=fixture({responses:{[paths[4]]:value}});assert.equal((await f.run()).code,'unexpected_response');assert.deepEqual(f.calls,paths);});
}
test('429 is surfaced, never retried',async()=>{const f=fixture({responses:{[paths[4]]:()=>Response.json({}, {status:429})}});assert.equal((await f.run()).code,'provider_rate_limited');assert.deepEqual(f.calls,paths);});
test('malformed token fails closed',async()=>{const f=fixture({responses:{[paths[0]]:{AccessToken:'fake\nkey',ExpiresIn:3600}}});assert.equal((await f.run()).code,'unexpected_response');assert.deepEqual(f.calls,paths.slice(0,1));});
test('request implementation must be explicit (no accidental network)',()=>{assert.throws(()=>createMemberReadinessProbe({environment:'stage',partnerId:'p',partnerSecret:'s',effortCode:'e',resolveAuthorizedLink:async()=>link}));});
test('redirect responses never followed',async()=>{const f=fixture({responses:{[paths[1]]:()=>new Response(null,{status:302,headers:{Location:'https://example.invalid'}})}});assert.equal((await f.run()).code,'provider_unavailable');assert.deepEqual(f.calls,paths.slice(0,2));});
test('transport exception never exposes sensitive details or retries',async()=>{const f=fixture({responses:{[paths[1]]:()=>{throw Error('private token');}}});assert.deepEqual(await f.run(),{code:'probe_unavailable'});assert.deepEqual(f.calls,paths.slice(0,2));});
test('even a no-report result requires unchanged authorization',async()=>{const f=fixture({resolve:n=>n>=5?{...link,state:'revoked'}:link,responses:{[paths[3]]:{ReportId:null}}});assert.equal((await f.run()).code,'link_not_authorized');assert.deepEqual(f.calls,paths.slice(0,4));});
