import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, randomBytes, timingSafeEqual, createHash} from 'node:crypto';
import {newPendingReference,createEnrollmentLinkProcessor} from '../netlify/functions/idiq-enrollment-webhook-readiness/link-core.mjs';
import readiness from '../netlify/functions/idiq-enrollment-webhook-readiness/index.mjs';
const userId='41adfed4-a32c-4cbb-9a86-d5935202d796', another='cad2d063-ae3f-402c-9b8f-77a33e4719da';
const now=1700000000000;
const make=({clock=now,env='stage'}={})=>{
 // Test-only wire format. NOT an IDIQ signature implementation.
 const signingKey=randomBytes(32), indexKey=randomBytes(32),sealKey=randomBytes(32);
 const pending=new Map(),events=new Map(),members=new Map();let calls=0;
 const pendingRef=(owner=userId,at=now)=>{const {record,reference}=newPendingReference({userId:owner,partnerId:'demo-partner',environment:env,now:at});pending.set(record.correlationDigest,record);return reference;};
 const verifyAndNormalize=async({rawBody,headers})=>{const expected=createHmac('sha256',signingKey).update(rawBody).digest();const got=Buffer.from(headers.signature||'','hex');if(got.length!==32||!timingSafeEqual(got,expected))throw Error();return JSON.parse(rawBody);};
 const atomicMatch=async row=>{calls++; const prior=events.get(row.eventDigest);if(prior)return prior.fingerprint===row.fingerprint?'duplicate':'conflict';const record=pending.get(row.correlationDigest);let result;
 if(!record||record.partnerId!==row.partnerId||record.environment!==row.environment)result='unmatched';else if(record.expiresAt<=row.receivedAt)result='expired';else if((record.member&&record.member!==row.membershipDigest)||(members.has(row.membershipDigest)&&members.get(row.membershipDigest)!==record.userId))result='conflict';else{record.member=row.membershipDigest;members.set(row.membershipDigest,record.userId);result='matched';}events.set(row.eventDigest,{fingerprint:row.fingerprint,result});return result;};
 const process=createEnrollmentLinkProcessor({environment:env,partnerId:'demo-partner',indexKey,sealKey,verifyAndNormalize,atomicMatch,now:()=>clock});
 const evt=(ref,overrides={})=>({eventId:'fixture-1',correlationRef:ref,membershipNo:'fictional-member-1',partnerId:'demo-partner',...overrides});
 const sign=value=>{const rawBody=Buffer.from(JSON.stringify(value));return {rawBody,headers:{signature:createHmac('sha256',signingKey).update(rawBody).digest('hex')}};};
 return {process,pendingRef,evt,sign,pending,events,members,calls:()=>calls};
};
test('valid authenticated event matches a server-issued pending reference, without returning secrets',async()=>{const m=make(),ref=m.pendingRef();assert.equal(ref.length,43);assert.deepEqual(await m.process(m.sign(m.evt(ref))),{code:'matched'});assert.equal(m.members.size,1);assert.ok(m.pending.get(createHash('sha256').update(ref).digest('hex')).member);assert.equal(m.calls(),1);});
test('tampering and missing signature never touch the ledger',async()=>{const m=make(),req=m.sign(m.evt(m.pendingRef()));req.rawBody=Buffer.from(req.rawBody.toString().replace('fictional-member-1','fictional-member-2'));assert.deepEqual(await m.process(req),{code:'unauthenticated_event'});assert.deepEqual(await m.process({...req,headers:{}}),{code:'unauthenticated_event'});assert.equal(m.calls(),0);});
test('replayed event is idempotent; reused ID with a changed member is rejected',async()=>{const m=make(),ref=m.pendingRef(),req=m.sign(m.evt(ref));assert.equal((await m.process(req)).code,'matched');assert.equal((await m.process(req)).code,'duplicate');assert.equal((await m.process(m.sign(m.evt(ref,{membershipNo:'fictional-member-2'})))).code,'conflict');assert.equal(m.members.size,1);});
test('a member cannot be reassigned across accounts',async()=>{const m=make(),a=m.pendingRef(),b=m.pendingRef(another);assert.equal((await m.process(m.sign(m.evt(a)))).code,'matched');assert.equal((await m.process(m.sign(m.evt(b,{eventId:'fixture-2'})))).code,'conflict');assert.equal(m.members.size,1);});
test('unmatched, expired and wrong-partner events cannot link accounts',async()=>{const m=make({clock:now+31*60*1000}),ref=m.pendingRef();assert.equal((await m.process(m.sign(m.evt(ref)))).code,'expired');assert.equal((await m.process(m.sign(m.evt(randomBytes(32).toString('base64url'),{eventId:'fixture-2'})))).code,'unmatched');assert.equal((await m.process(m.sign(m.evt(ref,{partnerId:'other'})))).code,'wrong_partner');assert.equal(m.members.size,0);});
test('rejects non-normalized fields and oversized body before writing',async()=>{const m=make(),ref=m.pendingRef();assert.equal((await m.process(m.sign(m.evt(ref,{email:'synthetic@example.invalid'})))).code,'invalid_event');assert.equal((await m.process({rawBody:Buffer.alloc(8193),headers:{}})).code,'invalid_event');assert.equal(m.calls(),0);});
test('readiness endpoint only offers status in the exact development context; POST never accepts a payload',async()=>{const url='https://development--harmonious-marzipan-a98a6b.netlify.app/api/idiq-stage-enrollment-webhook',ctx={deploy:{context:'branch-deploy'}};let r=await readiness(new Request(url),ctx);assert.equal(r.status,200);assert.deepEqual(await r.json(),{code:'awaiting_provider_webhook_contract',acceptsEvents:false});const req=new Request(url,{method:'POST',body:'synthetic'});r=await readiness(req,ctx);assert.equal(r.status,503);assert.equal(req.bodyUsed,false);assert.equal((await readiness(new Request(url),{deploy:{context:'production'}})).status,404);assert.equal((await readiness(new Request(url.replace('development--','')),ctx)).status,404);assert.equal((await readiness(new Request(url+'?token=bad'),ctx)).status,400);assert.equal((await readiness(new Request(url,{method:'PUT'}),ctx)).status,405);});
test('bad configuration or invalid pending reference fails closed',()=>{assert.throws(()=>newPendingReference({userId:'wrong',partnerId:'demo-partner',environment:'stage'}));const k=randomBytes(32);assert.throws(()=>createEnrollmentLinkProcessor({environment:'stage',partnerId:'demo-partner',indexKey:k,sealKey:k,verifyAndNormalize:async()=>{},atomicMatch:async()=>{}}));});
test('missing partner and wrongly typed identifiers are rejected',()=>{
 assert.throws(()=>newPendingReference({userId,environment:'stage'}));
 assert.throws(()=>newPendingReference({userId:[userId],partnerId:'demo-partner',environment:'stage'}));
});
test('persistence receives encrypted membership only, and errors do not leak',async()=>{
 const {reference}=newPendingReference({userId,partnerId:'demo-partner',environment:'stage',now});
 const indexKey=randomBytes(32),sealKey=randomBytes(32);
 const rows=[];
 const processor=createEnrollmentLinkProcessor({environment:'stage',partnerId:'demo-partner',indexKey,sealKey,now:()=>now,
 verifyAndNormalize:async()=>({eventId:'fictional-event',correlationRef:reference,membershipNo:'fictional-member',partnerId:'demo-partner'}),
 atomicMatch:async row=>{rows.push(row);throw Error('secret database diagnostic');}});
 for(let i=0;i<2;i++)assert.deepEqual(await processor({rawBody:Buffer.from('fixture'),headers:{}}),{code:'storage_unavailable'});
 assert.equal(rows.length,2);
 assert.equal(rows[0].membershipDigest,rows[1].membershipDigest);
 assert.equal(rows[0].fingerprint,rows[1].fingerprint);
 assert.notEqual(rows[0].ciphertext,rows[1].ciphertext);
 const {createDecipheriv}=await import('node:crypto');
 const bytes=Buffer.from(rows[0].ciphertext,'base64url');
 const decipher=createDecipheriv('aes-256-gcm',sealKey,bytes.subarray(0,12));
 decipher.setAAD(Buffer.from(JSON.stringify(['idiq-link-v1','stage','demo-partner',rows[0].correlationDigest,rows[0].membershipDigest])));
 decipher.setAuthTag(bytes.subarray(-16));
 assert.equal(Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString(),'fictional-member');
 assert.ok(!JSON.stringify(rows).includes('fictional-member'));
 assert.ok(!JSON.stringify(rows).includes(reference));
});
