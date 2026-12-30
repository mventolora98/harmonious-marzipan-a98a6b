// Development-only persistence adapter; no public route and no default network connection.
// The supplied query function must hold a separately reviewed server DB connection.
// Never pass database credentials/queries or raw references/memberships to the browser logs.
import {newPendingReference} from '../functions/idiq-enrollment-webhook-readiness/link-core.mjs';
const results=new Set(['matched','duplicate','unmatched','expired','conflict']);
const namespace='creditpilot_idiq_stage_link_private';
const oneCode=r=>Array.isArray(r?.rows)&&r.rows.length===1&&typeof r.rows[0].code==='string'?r.rows[0].code:'storage_unavailable';
const userPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createStageLinkStore({query,partnerId,verifyActor}){
 if(typeof query!=='function'||typeof verifyActor!=='function'||typeof partnerId!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(partnerId))throw Error('invalid_store_configuration');
 const resolveActor=async (session,purpose)=>{
   try {
     // Verify current authenticated and eligible user with server-side session validation;
     // caller cannot supply user ID or substitute a browser claim.
     // For status/revoke, do not require active paid-service eligibility. A verified
     // user must still be able to check status and cancel their own association.
     const id=await verifyActor(session,{purpose});
     return typeof id==='string'&&userPattern.test(id)?id:null;
   } catch {return null;}
 };
 const execute=async(sql,params)=>{
   try{return oneCode(await query(sql,params));}catch{return 'storage_unavailable';}
 };
 return {
  async issue(session){
   const userId=await resolveActor(session,'issue');
   if(!userId)return {code:'not_authorized'};
   const {reference,record}=newPendingReference({userId,partnerId,environment:'stage'});
   const code=await execute('select '+namespace+'.issue_pending($1,$2,$3,$4,$5) as code',
    [record.userId,record.partnerId,record.environment,record.correlationDigest,record.expiresAt]);
   if(code==='issued')return {code,reference};
   return {code:['not_authorized','review_required','conflict'].includes(code)?code:'storage_unavailable'};
  },
  // Pass only this method to createEnrollmentLinkProcessor *after* real webhook sender verification.
  async atomicMatch(row){
   if(!row||row.environment!=='stage'||row.partnerId!==partnerId)return 'unmatched';
   const code=await execute('select '+namespace+'.atomic_match($1,$2,$3,$4,$5,$6,$7,$8) as code',
    [row.environment,row.partnerId,row.eventDigest,row.correlationDigest,row.membershipDigest,row.fingerprint,row.ciphertext,row.receivedAt]);
   return results.has(code)?code:'storage_unavailable';
  },
  async status(session){
   const userId=await resolveActor(session,'status');
   if(!userId)return {code:'not_authorized'};
   const code=await execute('select '+namespace+'.link_status($1,$2,$3) as code',[userId,partnerId,'stage']);
   return {code:['not_authorized','not_started','waiting','expired','cancelled','matched','revoked','review_required'].includes(code)?code:'storage_unavailable'};
  },
  async revoke(session){
   const userId=await resolveActor(session,'revoke');
   if(!userId)return {code:'not_authorized'};
   const code=await execute('select '+namespace+'.revoke_link($1,$2,$3) as code',[userId,partnerId,'stage']);
   return {code:code==='revoked'?code:'storage_unavailable'};
  }
 };
}
