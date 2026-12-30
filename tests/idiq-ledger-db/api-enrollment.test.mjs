import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createStageApiEnrollment } from '../../netlify/lib/idiq-stage-api-enrollment.mjs';
const S='creditpilot_idiq_api_stage_private';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',unverified='33333333-3333-4333-8333-333333333333';
const fa='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',fb='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const fictional={Email:'fixture@example.invalid',FirstName:'Test',LastName:'Fixture',Ssn:'000000000',BirthDate:'01/01/1990',Street:'Fictional Street',City:'Test City',State:'CA',Zip:'00000'};
let pg;
const query=(q,p=[])=>pg.query(q,p);
const awaitRows=async(q,p)=>(await query(q,p)).rows;
const states=async()=>awaitRows(`select user_id,fixture_id,attempt_id,state,member_digest,member_ciphertext from ${S}.attempts order by user_id`);
before(async()=>{
 pg=new PGlite();await pg.waitReady;
 await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls; create schema auth;create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean not null);insert into auth.users values ('${a}',now(),false),('${b}',now(),false),('${unverified}',null,false);`);
 await pg.exec(await readFile(new URL('../../supabase/review/idiq-stage-api-enrollment.sql',import.meta.url),'utf8'));
});
after(async()=>{await pg?.close()});
beforeEach(async()=>{await pg.exec(`truncate ${S}.attempts`)});
const response=(v,status=200)=>new Response(JSON.stringify(v),{status});
function harness({fixtureId,member='fictional-member-a',enrollError,tokenError,fixtureOverrides={},externalReferenceEnabled=false,queries=query,resolver,changeAfterEnroll}={}){
 const calls=[];let changed=false;
 const indexKey=randomBytes(32),sealKey=randomBytes(32);
 const resolveFixture=resolver??(async session=>{
  if(!['a','b','unverified'].includes(session))return null;
  return {userId:session==='a'?a:session==='b'?b:unverified,fixtureId:fixtureId??(session==='a'?fa:fb),environment:'stage',partnerId:'mock-partner',providerApprovedFictionalFixture:!changed,previousEnrollmentClear:true,payload:{...fictional},...fixtureOverrides};
 });
 const config={environment:'stage',partnerId:'mock-partner',partnerSecret:'fictional-secret',offerCode:'fictional-offer',planCode:'fictional-plan',indexKey,sealKey,resolveFixture,query:queries,externalReferenceEnabled,request:async(url,init)=>{
   const path=new URL(url).pathname;assert.equal(new URL(url).host,'api-stage.identityiq.com');assert.equal(init.redirect,'error');assert.equal(init.method,'POST');
   calls.push({path,body:JSON.parse(init.body),authorization:init.headers.Authorization});
   if(path.endsWith('partner-token')){if(tokenError)return response({error:'private'},401);return response({AccessToken:'fixture-token',ExpiresIn:3600});}
   if(path.endsWith('enrollment/enroll')){if(enrollError==='timeout')throw Error('private provider timeout');if(enrollError==='bad')return response({error:'private'},400);if(enrollError==='missing')return response({Success:true});if(changeAfterEnroll)changed=true;return response({MembershipNo:member});}
   throw Error('unexpected network call');
 }};
 const flow=createStageApiEnrollment(config);return {flow,calls,config,sealKey};
}
const enrolls=h=>h.calls.filter(x=>x.path.endsWith('/enrollment/enroll'));
test('private SQL schema has RLS and denies all ordinary client and service roles',async()=>{
 for(const role of ['anon','authenticated','service_role']){const [r]=await awaitRows('select has_schema_privilege($1,$2,\'USAGE\') as schema_access,has_table_privilege($1,$3,\'SELECT\') as table_access,has_function_privilege($1,$4,\'EXECUTE\') as fn_access',[role,S,S+'.attempts',S+'.claim_attempt(text,uuid,uuid,uuid)']);assert.deepEqual(r,{schema_access:false,table_access:false,fn_access:false});}
 const [r]=await awaitRows('select relrowsecurity from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname=$1 and c.relname=\'attempts\'',[S]);assert.equal(r.relrowsecurity,true);
});
test('stage-only configuration rejects production, missing keys, and shared index/seal key',()=>{const {config}=harness();for(const x of [{environment:'production'},{sealKey:config.indexKey},{partnerSecret:''},{resolveFixture:null}])assert.throws(()=>createStageApiEnrollment({...config,...x}),/invalid_stage_enrollment_configuration/);});
test('successful response binds initiating account automatically with encrypted membership; no extra browser fields or report access',async()=>{
 const h=harness();assert.deepEqual(await h.flow.status('a'),{code:'not_started'});assert.deepEqual(await h.flow.enroll('a'),{code:'linked'});
 assert.equal(enrolls(h).length,1);assert.deepEqual(enrolls(h)[0].body,{...fictional,OfferCode:'fictional-offer',PlanCode:'fictional-plan',BypassBureauAuth:false});assert.equal(enrolls(h)[0].authorization,'Bearer fixture-token');
 const [r]=await states();assert.equal(r.user_id,a);assert.equal(r.state,'linked');assert.match(r.member_digest,/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(r).includes('fictional-member-a'));assert.ok(!JSON.stringify(r).includes(fictional.Email));
 const bytes=Buffer.from(r.member_ciphertext,'base64url');const decipher=createDecipheriv('aes-256-gcm',h.sealKey,bytes.subarray(0,12));decipher.setAAD(Buffer.from(JSON.stringify(['stage-api-enroll-v1','mock-partner',a,r.attempt_id])));decipher.setAuthTag(bytes.subarray(-16));assert.equal(Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString(),'fictional-member-a');
 assert.deepEqual(await h.flow.status('b'),{code:'not_started'});assert.deepEqual(await h.flow.status('a'),{code:'linked'});
});
test('repeated and simultaneous account requests make just one enrollment call',async()=>{const h=harness();const result=await Promise.all([h.flow.enroll('a'),h.flow.enroll('a')]);assert.ok(result.some(x=>x.code==='linked'));assert.equal(enrolls(h).length,1);assert.deepEqual(await h.flow.enroll('a'),{code:'linked'});assert.equal(enrolls(h).length,1);});
test('same provider fixture cannot be used by another account',async()=>{const h=harness({fixtureId:fa});assert.equal((await h.flow.enroll('a')).code,'linked');assert.equal((await h.flow.enroll('b')).code,'fixture_reserved');assert.equal(enrolls(h).length,1);});
test('duplicate provider member cannot overwrite first account binding',async()=>{const h=harness();assert.equal((await h.flow.enroll('a')).code,'linked');assert.equal((await h.flow.enroll('b')).code,'reconciliation_required');const items=await states();assert.deepEqual(items.map(x=>x.state),['linked','reconciliation_required']);assert.equal(items[1].member_ciphertext,null);});
test('missing, unverified, or not-provider-approved fixtures cannot enroll',async()=>{const h=harness();assert.equal((await h.flow.enroll('missing')).code,'fixture_not_authorized');assert.equal((await h.flow.enroll('unverified')).code,'not_authorized');assert.equal(h.calls.length,0);for(const fixtureOverrides of [{providerApprovedFictionalFixture:false},{environment:'production'},{previousEnrollmentClear:false},{partnerId:'wrong'},{payload:{...fictional,BypassBureauAuth:true}}]){const other=harness({fixtureOverrides});assert.equal((await other.flow.enroll('a')).code,'fixture_not_authorized');assert.equal(other.calls.length,0);}assert.equal((await states()).length,0);});
test('partner auth failure never claims fixture or attempts enrollment',async()=>{const h=harness({tokenError:true});assert.equal((await h.flow.enroll('a')).code,'partner_auth_unavailable');assert.equal(enrolls(h).length,0);assert.equal((await states()).length,0);});
for(const enrollError of ['timeout','bad','missing'])test(`ambiguous provider result (${enrollError}) blocks automatic retries`,async()=>{const h=harness({enrollError});assert.equal((await h.flow.enroll('a')).code,'reconciliation_required');assert.equal((await states())[0].state,'reconciliation_required');assert.equal((await h.flow.enroll('a')).code,'reconciliation_required');assert.equal(enrolls(h).length,1);});
test('withdrawn fixture authorization during provider request preserves lock without storing member',async()=>{const h=harness({changeAfterEnroll:true});assert.equal((await h.flow.enroll('a')).code,'reconciliation_required');const [r]=await states();assert.equal(r.member_ciphertext,null);assert.equal(enrolls(h).length,1);});
test('lost claim acknowledgement persists sending lock and cannot repeat enrollment',async()=>{const h=harness({queries:async(q,p)=>{const r=await query(q,p);if(q.includes('claim_attempt'))throw Error('lost acknowledgement');return r;}});assert.equal((await h.flow.enroll('a')).code,'storage_unavailable');assert.equal((await states())[0].state,'sending');assert.equal((await h.flow.enroll('a')).code,'sending');assert.equal(enrolls(h).length,0);});
test('lost completion acknowledgement returns existing linked result without creating another member',async()=>{const h=harness({queries:async(q,p)=>{const r=await query(q,p);if(q.includes('finish_attempt'))throw Error('lost acknowledgement');return r;}});assert.equal((await h.flow.enroll('a')).code,'linked');assert.equal((await h.flow.enroll('a')).code,'linked');assert.equal(enrolls(h).length,1);});
test('storage outage after provider call leaves durable sending lock; no repeat call',async()=>{const h=harness({queries:async(q,p)=>{if(q.includes('finish_attempt')||q.includes('mark_uncertain'))throw Error('db offline');return query(q,p);}});assert.equal((await h.flow.enroll('a')).code,'reconciliation_required');assert.equal((await states())[0].state,'sending');assert.equal((await h.flow.enroll('a')).code,'sending');assert.equal(enrolls(h).length,1);});
test('optional external customer reference is server-generated attempt ID only when explicitly enabled',async()=>{const h=harness({externalReferenceEnabled:true});assert.equal((await h.flow.enroll('a')).code,'linked');assert.equal(enrolls(h)[0].body.ExtCustomerRefNo,(await states())[0].attempt_id);});
test('wrong attempt identifier cannot complete another account attempt',async()=>{const h=harness({enrollError:'timeout'});await h.flow.enroll('a');const [r]=await states();const result=await query(`select ${S}.finish_attempt($1,$2,$3,$4,$5) as code`,['mock-partner',b,r.attempt_id,'a'.repeat(64),'A'.repeat(48)]);assert.equal(result.rows[0].code,'not_found');assert.equal((await states())[0].state,'reconciliation_required');});
