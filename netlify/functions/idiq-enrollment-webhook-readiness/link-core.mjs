// Transport-independent linking core. Not an IDIQ wire-format or signature specification.
// No HTTP handler imports this module until the provider contract has been confirmed.
import { createHash, createHmac, createCipheriv, randomBytes } from 'node:crypto';
const opaque = /^[A-Za-z0-9_-]{43}$/;
const identifier = /^[A-Za-z0-9_.:-]{1,128}$/;
const memberNo = /^[A-Za-z0-9_-]{1,80}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = s => createHash('sha256').update(s).digest('hex');
const scoped = (key, ...parts) => createHmac('sha256', key).update(JSON.stringify(parts)).digest('hex');
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length===fields.length && fields.every(k=>Object.hasOwn(value,k));
const hasKey = k => Buffer.isBuffer(k) && k.length===32;
export function newPendingReference({ userId, partnerId, environment, now=Date.now(), ttlMs=30*60*1000 }) {
 if(typeof userId!=='string'||!uuid.test(userId)||typeof partnerId!=='string'||!identifier.test(partnerId)||!['stage','production'].includes(environment)||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(ttlMs)||ttlMs<60000||ttlMs>86400000||!Number.isSafeInteger(now+ttlMs))throw Error('invalid_pending_reference');
 const reference=randomBytes(32).toString('base64url');
 return { reference, record:{ userId, partnerId, environment, correlationDigest:digest(reference), expiresAt:now+ttlMs }};
}
// verifyAndNormalize is a trusted server adapter that authenticates the raw event before returning
// the four INTERNAL fields below; the provider has not yet supplied that wire/signature contract.
// atomicMatch must transactionally enforce replay, expiry, partner, reference and membership uniqueness.
export function createEnrollmentLinkProcessor({environment,partnerId,indexKey,sealKey,verifyAndNormalize,atomicMatch,now=Date.now}) {
 if(!['stage','production'].includes(environment)||typeof partnerId!=='string'||!identifier.test(partnerId)||!hasKey(indexKey)||!hasKey(sealKey)||indexKey.equals(sealKey)||typeof verifyAndNormalize!=='function'||typeof atomicMatch!=='function'||typeof now!=='function')throw Error('invalid_link_processor_configuration');
 return async ({rawBody,headers})=>{
  if(!Buffer.isBuffer(rawBody)||rawBody.length===0||rawBody.length>8192)return {code:'invalid_event'};
  let event;
  try {event=await verifyAndNormalize({rawBody,headers});}catch{return {code:'unauthenticated_event'};}
  const fieldNames=['eventId','correlationRef','membershipNo','partnerId'];
  if(!exact(event,fieldNames)||fieldNames.some(k=>typeof event[k]!=='string')||!identifier.test(event.eventId)||!opaque.test(event.correlationRef)||!memberNo.test(event.membershipNo)||!identifier.test(event.partnerId))return {code:'invalid_event'};
  if(event.partnerId!==partnerId)return {code:'wrong_partner'};
  const eventDigest=scoped(indexKey,'event',environment,partnerId,event.eventId);
  const membershipDigest=scoped(indexKey,'membership',environment,partnerId,event.membershipNo);
  const correlationDigest=digest(event.correlationRef);
  const fingerprint=scoped(indexKey,'fingerprint',environment,partnerId,eventDigest,correlationDigest,membershipDigest);
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',sealKey,iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['idiq-link-v1',environment,partnerId,correlationDigest,membershipDigest])));
  const ciphertext=Buffer.concat([iv,cipher.update(event.membershipNo,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  const receivedAt=now();if(!Number.isSafeInteger(receivedAt)||receivedAt<0)return {code:'storage_unavailable'};
  try {
   const outcome=await atomicMatch({environment,partnerId,eventDigest,correlationDigest,membershipDigest,fingerprint,ciphertext,receivedAt});
   return {code:['matched','duplicate','unmatched','expired','conflict'].includes(outcome)?outcome:'storage_unavailable'};
  } catch {return {code:'storage_unavailable'};}
 };
}
