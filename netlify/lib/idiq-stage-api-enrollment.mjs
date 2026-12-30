// Unregistered stage-only candidate. Never expose an endpoint with a browser-supplied
// enrollment payload, member identifier, reference, or account ID. No production calls.
import { createCipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
const BASE='https://api-stage.identityiq.com/pif-service/v1';
const SCHEMA='creditpilot_idiq_api_stage_private';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const identifier=/^[A-Za-z0-9_.:-]{1,128}$/;
const membership=/^[A-Za-z0-9_-]{1,80}$/;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const valid=(v,re)=>typeof v==='string'&&re.test(v);
const nonempty=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const permittedCodes=new Set(['not_started','not_authorized','sending','linked','reconciliation_required','fixture_reserved']);
const normalizeState=code=>permittedCodes.has(code)?code:'storage_unavailable';
const required=['Email','FirstName','LastName','Ssn','BirthDate','Street','City','State','Zip'];
const optional=['MiddleNameInitial','Address2','Phone'];
function isoDate(s) {
 if(!valid(s,/^\d{2}\/\d{2}\/\d{4}$/))return false;
 const [m,d,y]=s.split('/').map(Number);const date=new Date(Date.UTC(y,m-1,d));
 return y>=1900&&date.getUTCFullYear()===y&&date.getUTCMonth()+1===m&&date.getUTCDate()===d;
}
function fixturePayload(v) {
 if(!obj(v)||required.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k)))return null;
 if(!nonempty(v.Email,254)||!valid(v.Email,/^[^\s@]+@[^\s@]+\.[^\s@]+$/)||!valid(v.FirstName,/^[A-Za-z'-]{1,15}$/)||!valid(v.LastName,/^[A-Za-z'-]{1,15}$/)||!valid(v.Ssn,/^\d{9}$/)||!isoDate(v.BirthDate)||!nonempty(v.Street,50)||!nonempty(v.City,30)||!valid(v.State,/^[A-Z]{2}$/)||!valid(v.Zip,/^\d{5}$/))return null;
 if(Object.hasOwn(v,'MiddleNameInitial')&&!valid(v.MiddleNameInitial,/^[A-Za-z]$/))return null;
 if(Object.hasOwn(v,'Address2')&&!nonempty(v.Address2,50))return null;
 if(Object.hasOwn(v,'Phone')&&!valid(v.Phone,/^\d{10}$/))return null;
 return Object.fromEntries([...required,...optional].filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
}
async function boundedJson(r){
 if(r.status!==200||!r.body||Number(r.headers.get('content-length'))>65536)throw Error('provider_response');
 const reader=r.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel().catch(()=>{});throw Error('oversized');}chunks.push(value);}
 let v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));if(typeof v==='string')v=JSON.parse(v);
 if(!obj(v)||v.Success===false||v.success===false||Object.hasOwn(v,'Error')||Object.hasOwn(v,'error'))throw Error('provider_response');return v;
 }finally{reader.releaseLock();}
}
function token(v){const t=v.AccessToken;const expiry=v.ExpiresIn;if(!nonempty(t,16384)||/\s/.test(t)||!Number.isSafeInteger(expiry)||expiry<1||expiry>86400)throw Error('provider_token');return t;}

// The query adapter must commit each invocation before resolving. The resolver MUST
// use the authoritative session and provider-confirmed fictional fixture assigned to
// that specific account and check the older enrollment ledgers for unresolved attempts.
// New fixture IDs cannot bypass earlier uncertain enrollments. No default DB/network.
export function createStageApiEnrollment({environment,partnerId,partnerSecret,offerCode,planCode,indexKey,sealKey,resolveFixture,query,request,externalReferenceEnabled=false}={}){
 if(environment!=='stage'||!valid(partnerId,identifier)||!nonempty(partnerSecret,2048)||!valid(offerCode,identifier)||!valid(planCode,identifier)||!Buffer.isBuffer(indexKey)||indexKey.length!==32||!Buffer.isBuffer(sealKey)||sealKey.length!==32||indexKey.equals(sealKey)||typeof resolveFixture!=='function'||typeof query!=='function'||typeof request!=='function'||typeof externalReferenceEnabled!=='boolean')throw Error('invalid_stage_enrollment_configuration');
 async function resolve(session,purpose){
   try{const f=await resolveFixture(session,{purpose,environment:'stage',partnerId});
    if(!obj(f)||f.environment!=='stage'||f.partnerId!==partnerId||f.providerApprovedFictionalFixture!==true||f.previousEnrollmentClear!==true||!valid(f.userId,uuid)||!valid(f.fixtureId,uuid))return null;
    const payload=fixturePayload(f.payload);return payload?{userId:f.userId,fixtureId:f.fixtureId,payload}:null;
   }catch{return null;}
 }
 async function db(fn,values){const placeholders=values.map((_,i)=>'$'+(i+1)).join(',');const r=await query('select '+SCHEMA+'.'+fn+'('+placeholders+') as code',values);if(r?.rows?.length!==1||typeof r.rows[0].code!=='string')throw Error('storage_unavailable');return r.rows[0].code;}
 const same=(a,b)=>!!b&&a.userId===b.userId&&a.fixtureId===b.fixtureId&&JSON.stringify(a.payload)===JSON.stringify(b.payload);
 async function provider(path,body,auth){return boundedJson(await request(BASE+path,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json',Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)}));}
 return {
  async status(session){const f=await resolve(session,'status');if(!f)return {code:'fixture_not_authorized'};try{return {code:normalizeState(await db('attempt_status',[partnerId,f.userId]))};}catch{return {code:'storage_unavailable'};}},
  async enroll(session){
   const f=await resolve(session,'enroll');if(!f)return {code:'fixture_not_authorized'};
   try{const state=await db('attempt_status',[partnerId,f.userId]);if(state!=='not_started')return {code:normalizeState(state)};}catch{return {code:'storage_unavailable'};}
   let pt;try{pt=token(await provider('/partner-token',{PartnerId:partnerId,PartnerSecret:partnerSecret}));}catch{return {code:'partner_auth_unavailable'};}
   if(!same(f,await resolve(session,'enroll')))return {code:'fixture_not_authorized'};
   const attempt=randomUUID();
   try{const result=await db('claim_attempt',[partnerId,f.userId,f.fixtureId,attempt]);if(result!=='claimed')return {code:normalizeState(result)};}catch{return {code:'storage_unavailable'};}
   // Claim is committed BEFORE the irreversible provider call. Never retry after a
   // claim, including timeout, provider rejection, process crash, or failed commit.
   try{
    if(!same(f,await resolve(session,'enroll')))throw Error('authorization_changed');
    const response=await provider('/enrollment/enroll',{...f.payload,OfferCode:offerCode,PlanCode:planCode,BypassBureauAuth:false,...(externalReferenceEnabled?{ExtCustomerRefNo:attempt}:{})},pt);
    if(!valid(response.MembershipNo,membership))throw Error('invalid_member');
    // Bind only the membership returned by this server-initiated enrollment; no
    // webhook email matching and no client-supplied membership number.
    const digest=createHmac('sha256',indexKey).update(JSON.stringify(['stage',partnerId,response.MembershipNo])).digest('hex');
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',sealKey,iv);
    cipher.setAAD(Buffer.from(JSON.stringify(['stage-api-enroll-v1',partnerId,f.userId,attempt])));
    const sealed=Buffer.concat([iv,cipher.update(response.MembershipNo,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64url');
    // Authorization may have been withdrawn while provider was processing; hold for reconciliation.
    if(!same(f,await resolve(session,'enroll')))throw Error('authorization_changed');
    const result=await db('finish_attempt',[partnerId,f.userId,attempt,digest,sealed]);
    if(result==='linked')return {code:'linked'};
    throw Error('link_not_saved');
   }catch{
    // If final commit succeeded but acknowledgement was lost, mark_uncertain returns
    // linked, never overwrites a completed binding. If DB unavailable, sending remains locked.
    try{if(await db('mark_uncertain',[partnerId,f.userId,attempt])==='linked')return {code:'linked'};}catch{}
    return {code:'reconciliation_required'};
   }
  }
 };
}
