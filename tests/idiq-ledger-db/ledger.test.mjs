import {before, after, beforeEach, afterEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createStageLinkStore} from '../../netlify/lib/idiq-stage-link-store.mjs';
import {createEnrollmentLinkProcessor} from '../../netlify/functions/idiq-enrollment-webhook-readiness/link-core.mjs';
let db;
const S='creditpilot_idiq_stage_link_private';
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
const unverified='33333333-3333-4333-8333-333333333333', anonymous='44444444-4444-4444-8444-444444444444';
const partner='mock-partner', otherPartner='mock-other-partner';
const hash=value=>createHash('sha256').update(value).digest('hex');
const sql=async(q,p=[])=>db.query(q,p);
const rows=async(q,p)=> (await sql(q,p)).rows;
const count=async(table)=>Number((await rows('select count(*) from '+S+'.'+table))[0].count);
const verifyActor=async session=>({a,b,unverified,anonymous}[session]??null);
let store, process, sign, event;
before(async()=>{
 db=new PGlite();
 await db.waitReady;
 // Mock Supabase roles and auth schema; this runs in an EMPTY local Postgres engine.
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;
 create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean not null);
 insert into auth.users values ('${a}',now(),false),('${b}',now(),false),('${unverified}',null,false),('${anonymous}',now(),true);`);
 await db.exec(await readFile(new URL('../../supabase/review/idiq-stage-link-ledger.sql',import.meta.url),'utf8'));
});
after(async()=>{await db?.close();});
beforeEach(async()=>{
 await db.exec('begin');
 store=createStageLinkStore({query:sql,partnerId:partner,verifyActor});
 const mockKey=randomBytes(32), indexKey=randomBytes(32), sealKey=randomBytes(32);
 // Deliberately invented fixture signature; NOT a claim about IDIQ's webhook signature.
 sign=value=>{const rawBody=Buffer.from(JSON.stringify(value));return {rawBody,headers:{signature:createHmac('sha256',mockKey).update(rawBody).digest('hex')}};};
 event=(ref,fields={})=>({eventId:'fixture-event-1',correlationRef:ref,membershipNo:'fictional-member',partnerId:partner,...fields});
 process=createEnrollmentLinkProcessor({environment:'stage',partnerId:partner,indexKey,sealKey,
   verifyAndNormalize:async({rawBody,headers})=>{
     const got=Buffer.from(headers.signature??'','hex'), expected=createHmac('sha256',mockKey).update(rawBody).digest();
     if(got.length!==expected.length||!timingSafeEqual(got,expected))throw Error('fixture authentication failure');
     return JSON.parse(rawBody);
   },
   atomicMatch:store.atomicMatch});
});
afterEach(async()=>{await db.exec('rollback');});
const issue=async(session='a')=>{const r=await store.issue(session);assert.equal(r.code,'issued');assert.equal(r.reference.length,43);return r.reference;};
const dispatch=async(ref,fields)=> (await process(sign(event(ref,fields)))).code;
test('database grants deny every client role, including service_role',async()=>{
 for(const role of ['anon','authenticated','service_role']){
   const [r]=await rows(`select has_schema_privilege($1,$2,'USAGE') as allowed,
    has_table_privilege($1,$3,'SELECT') as can_read,
    has_function_privilege($1,$4,'EXECUTE') as can_write`,
    [role,S,S+'.bindings',S+'.atomic_match(text,text,text,text,text,text,text,bigint)']);
   assert.deepEqual(r,{allowed:false,can_read:false,can_write:false});
 }
 const r=await rows(`select relname,relrowsecurity from pg_class join pg_namespace on pg_namespace.oid=pg_class.relnamespace
 where nspname=$1 and relkind='r' order by relname`,[S]);
 assert.deepEqual(r.map(x=>x.relrowsecurity),[true,true,true]);
});
test('no pending references for missing, unverified, or anonymous identities',async()=>{
 for(const session of ['missing','unverified','anonymous'])assert.deepEqual(await store.issue(session),{code:'not_authorized'});
 assert.equal(await count('pending'),0);
});
test('match stores encrypted member and digested reference only',async()=>{
 const ref=await issue();
 assert.equal(await dispatch(ref),'matched');
 const [r]=await rows('select * from '+S+'.bindings');
 assert.equal(r.user_id,a);assert.equal(r.correlation_digest,hash(ref));assert.equal(r.state,'matched');
 assert.match(r.membership_digest,/^[0-9a-f]{64}$/);assert.match(r.ciphertext,/^[A-Za-z0-9_-]+$/);
 assert.ok(!JSON.stringify(r).includes('fictional-member'));assert.ok(!JSON.stringify(r).includes(ref));
 assert.equal(await count('events'),1);
});
test('tampered message cannot access storage',async()=>{
 const ref=await issue();const req=sign(event(ref));
 req.rawBody=Buffer.from(req.rawBody.toString().replace('fictional-member','forged-member'));
 assert.equal((await process(req)).code,'unauthenticated_event');assert.equal(await count('bindings'),0);assert.equal(await count('events'),0);
});
test('idempotent delivery and changed event ID payload conflict',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref),'matched');assert.equal(await dispatch(ref),'duplicate');
 assert.equal(await dispatch(ref,{membershipNo:'different-member'}),'conflict');
 assert.equal(await count('events'),1);assert.equal(await count('bindings'),1);
});
test('new event for same consumed reference does not create another binding',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref),'matched');assert.equal(await dispatch(ref,{eventId:'fixture-event-2'}),'duplicate');assert.equal(await count('bindings'),1);
});
test('one account cannot be linked to a second member or issue another reference',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref),'matched');
 assert.deepEqual(await store.issue('a'),{code:'review_required'});
 assert.equal(await dispatch(ref,{eventId:'fixture-event-2',membershipNo:'different-member'}),'conflict');
 assert.equal(await count('bindings'),1);
});
test('same membership cannot be reassigned to a second account',async()=>{
 const r1=await issue('a'), r2=await issue('b');assert.equal(await dispatch(r1),'matched');
 assert.equal(await dispatch(r2,{eventId:'fixture-event-2'}),'conflict');assert.equal(await count('bindings'),1);
 assert.equal((await rows('select user_id from '+S+'.bindings'))[0].user_id,a);
});
test('new pending reference cancels prior one',async()=>{
 const r1=await issue(),r2=await issue();
 assert.equal(await dispatch(r1),'conflict');assert.equal(await dispatch(r2,{eventId:'fixture-event-2'}),'matched');
 assert.equal(await count('bindings'),1);
});
test('unknown reference cannot link any account',async()=>{
 assert.equal(await dispatch(randomBytes(32).toString('base64url')),'unmatched');assert.equal(await count('bindings'),0);
});
test('database clock refuses expired reference',async()=>{
 const ref=await issue();
 await sql('update '+S+'.pending set created_ms=$1,expires_ms=$2 where correlation_digest=$3',[Date.now()-120000,Date.now()-60000,hash(ref)]);
 assert.equal(await dispatch(ref),'expired');assert.equal(await count('bindings'),0);
});
test('other partner references cannot be matched',async()=>{
 const other=createStageLinkStore({query:sql,partnerId:otherPartner,verifyActor});
 const r=await other.issue('a');assert.equal(r.code,'issued');
 assert.equal(await dispatch(r.reference),'unmatched');assert.equal(await count('bindings'),0);
});
test('wrong partner event rejected before database',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref,{partnerId:otherPartner}),'wrong_partner');assert.equal(await count('events'),0);
});
test('account loses verification after reference issuance',async()=>{
 const ref=await issue();await sql('update auth.users set email_confirmed_at=null where id=$1',[a]);
 assert.equal(await dispatch(ref),'conflict');assert.equal(await count('bindings'),0);
});
test('revocation cancels in-flight references and rejects subsequent callbacks',async()=>{
 const ref=await issue();assert.deepEqual(await store.revoke('a'),{code:'revoked'});
 assert.equal(await dispatch(ref),'conflict');assert.equal(await count('bindings'),0);
});
test('revoked match erases ciphertext and cannot be revived by replay',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref),'matched');
 await store.revoke('a');
 const [r]=await rows('select state,ciphertext,revoked_ms from '+S+'.bindings');
 assert.equal(r.state,'revoked');assert.equal(r.ciphertext,null);assert.ok(r.revoked_ms);
 assert.equal(await dispatch(ref),'duplicate');assert.equal(await dispatch(ref,{eventId:'fixture-new'}),'conflict');
 assert.deepEqual(await store.issue('a'),{code:'review_required'});
 const other=await issue('b');assert.equal(await dispatch(other,{eventId:'fixture-other'}),'conflict');
 assert.equal((await rows('select state from '+S+'.bindings'))[0].state,'revoked');
});
test('production calls fail closed even when invoked directly',async()=>{
 const code=await rows('select '+S+'.issue_pending($1,$2,$3,$4,$5) as code',[a,partner,'production','a'.repeat(64),Date.now()+600000]);assert.equal(code[0].code,'invalid_request');
 const r=await rows('select '+S+'.atomic_match($1,$2,$3,$4,$5,$6,$7,$8) as code',['production',partner,...Array(4).fill('a'.repeat(64)),'x'.repeat(50),Date.now()]);assert.equal(r[0].code,'invalid_request');assert.equal(await count('bindings'),0);
});
test('authorization or storage errors do not expose private diagnostic',async()=>{
 const denied=createStageLinkStore({query:async()=>{throw Error('secret diagnostic')},partnerId:partner,verifyActor});
 assert.deepEqual(await denied.issue('a'),{code:'storage_unavailable'});assert.deepEqual(await denied.revoke('a'),{code:'storage_unavailable'});
 const noActor=createStageLinkStore({query:sql,partnerId:partner,verifyActor:async()=>{throw Error('private');}});
 assert.deepEqual(await noActor.issue('a'),{code:'not_authorized'});assert.equal(await count('pending'),0);
});
test('SQL failure at final event write rolls back membership and consumed reference',async()=>{
 const ref=await issue();
 await db.exec(`create function ${S}.test_event_failure() returns trigger language plpgsql as $$ begin raise exception 'fixture failure'; end $$;
 create trigger test_event_failure before insert on ${S}.events for each row execute function ${S}.test_event_failure();
 savepoint before_match;`);
 // Postgres raises the error and the adapter returns a sanitized failure.
 assert.equal(await dispatch(ref),'storage_unavailable');
 await db.exec('rollback to savepoint before_match');
 assert.equal(await count('bindings'),0);assert.equal(await count('events'),0);
 assert.equal((await rows('select state from '+S+'.pending'))[0].state,'pending');
});
test('customer status only shows own state, never another account or identifiers',async()=>{
 assert.deepEqual(await store.status('a'),{code:'not_started'});
 const ref=await issue('a');assert.deepEqual(await store.status('a'),{code:'waiting'});
 assert.deepEqual(await store.status('b'),{code:'not_started'});
 assert.equal(await dispatch(ref),'matched');assert.deepEqual(await store.status('a'),{code:'matched'});
 assert.deepEqual(await store.status('b'),{code:'not_started'});
 assert.deepEqual(await store.status('missing'),{code:'not_authorized'});
 await store.revoke('a');assert.deepEqual(await store.status('a'),{code:'revoked'});
});
test('status reflects replacement, expiry, and cancellation',async()=>{
 await issue();const ref=await issue();assert.deepEqual(await store.status('a'),{code:'waiting'});
 await sql('update '+S+'.pending set created_ms=$1,expires_ms=$2 where correlation_digest=$3',[Date.now()-120000,Date.now()-60000,hash(ref)]);
 assert.deepEqual(await store.status('a'),{code:'expired'});await store.revoke('a');
 assert.deepEqual(await store.status('a'),{code:'cancelled'});
});
test('verified but not newly eligible customer may still revoke or check status',async()=>{
 const ref=await issue();assert.equal(await dispatch(ref),'matched');
 const ended=createStageLinkStore({query:sql,partnerId:partner,verifyActor:async(session,{purpose})=>purpose==='issue'?null:a});
 assert.deepEqual(await ended.issue('a'),{code:'not_authorized'});assert.deepEqual(await ended.status('a'),{code:'matched'});
 assert.deepEqual(await ended.revoke('a'),{code:'revoked'});assert.deepEqual(await ended.status('a'),{code:'revoked'});
});
test('direct client SQL read and status invocation are actually denied',async()=>{
 for(const role of ['anon','authenticated','service_role']){
   await db.exec('set local role '+role+'; savepoint role_check;');
   await assert.rejects(()=>rows('select * from '+S+'.bindings'),{code:'42501'});
   await db.exec('rollback to savepoint role_check;');
   await assert.rejects(()=>rows('select '+S+'.link_status($1,$2,$3)',[a,partner,'stage']),{code:'42501'});
   await db.exec('rollback to savepoint role_check; reset role;');
 }
});
