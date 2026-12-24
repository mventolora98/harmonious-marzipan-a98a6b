// Development-only, owner-authorized IdentityIQ partner authentication diagnostic.
// No member endpoints, enrollment, consumer data, or billing operations.
import {createHash} from 'node:crypto';
const HOST = 'development--harmonious-marzipan-a98a6b.netlify.app';
const TOKEN_URL = 'https://api-stage.identityiq.com/pif-service/v1/partner-token';
const AGREEMENT_VERSION = 'dev-2026-12-19-v1';
const reply = (code, status=200, details={}) => new Response(
  JSON.stringify({code, ...details}),
  {status, headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}}
);
let cache = null, pending = null;
async function checkPartner(id, secret) {
  const fingerprint=createHash('sha256').update(JSON.stringify([id,secret])).digest('hex');
  if (cache && cache.fingerprint===fingerprint && cache.until>Date.now()) return {code:'connected',cached:true};
  if (pending && pending.fingerprint===fingerprint) return pending.promise;
  const promise = (async () => {
    try {
      const response = await fetch(TOKEN_URL,{
        method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({PartnerId:id,PartnerSecret:secret}),
        signal:AbortSignal.timeout(8000),redirect:'manual'
      });
      const providerStatus=response.status;
      if ([400,401,403].includes(providerStatus)) return {code:'invalid_credentials',providerStatus,detail:'http_rejected'};
      if (providerStatus!==200) return {code:'provider_unavailable',providerStatus,detail:'http_status'};
      let data;
      try { data=await response.json(); }
      catch(e) { return {code:'provider_unavailable',providerStatus,detail:e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'invalid_json'}; }
      // Support the documented field names and common JSON serializer casing.
      const token=data?.AccessToken??data?.accessToken??data?.access_token;
      const rawExpiry=data?.ExpiresIn??data?.expiresIn??data?.expires_in;
      const expiry=typeof rawExpiry==='string'&&/^\d+$/.test(rawExpiry)?Number(rawExpiry):rawExpiry;
      if (data?.success===false||data?.Success===false||typeof token!=='string'||!token.trim())
        return {code:'provider_unavailable',providerStatus,detail:'token_not_found'};
      if (!Number.isFinite(expiry)||!Number.isInteger(expiry)||expiry<=0||expiry>86400)
        return {code:'provider_unavailable',providerStatus,detail:'expiry_unrecognized'};
      // Cache only successful authentication metadata, never the access token.
      if (expiry>60) cache={fingerprint,until:Date.now()+(Math.min(expiry,3600)-60)*1000};
      return {code:'connected',cached:false,providerStatus};
    } catch(e) { return {code:'provider_unavailable',detail:e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'network_error'}; }
  })();
  pending = {fingerprint,promise};
  try { return await promise; }
  finally { if(pending?.promise===promise) pending=null; }
}
export default async function(req) {
  const url=new URL(req.url);
  if(url.hostname!==HOST) return reply('not_found',404);
  if(req.method!=='POST') return reply('method_not_allowed',405);
  if(url.search || req.body!==null) return reply('invalid_request',400);
  const auth=req.headers.get('authorization');
  if(!auth || !/^Bearer [^\s]+$/.test(auth)) return reply('login_required',401);
  const base=Netlify.env.get('SUPABASE_URL'), key=Netlify.env.get('SUPABASE_ANON_KEY');
  if(!base || !key) return reply('authorization_unavailable',503);
  try {
    const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
    const user=await fetch(base+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!user.ok) return reply('login_required',401);
    if(!(await user.json())?.email_confirmed_at) return reply('login_required',401);
    const owner=await fetch(base+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers,body:'{}',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!owner.ok) return reply('authorization_unavailable',503);
    if(await owner.json()!==true) return reply('owner_required',403);
    const agreement=await fetch(base+'/rest/v1/rpc/creditpilot_preview_onboarding_status',{method:'POST',headers,body:'{}',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!agreement.ok) return reply('authorization_unavailable',503);
    const receipt=(await agreement.json())?.[0];
    if(receipt?.version!==AGREEMENT_VERSION || !receipt.acknowledged_at) return reply('agreement_required',403);
    const id=Netlify.env.get('IDIQ_STAGE_PARTNER_ID'), secret=Netlify.env.get('IDIQ_STAGE_PARTNER_SECRET');
    if(!id?.trim() || !secret?.trim()) return reply('not_configured',503);
    const result=await checkPartner(id,secret);
    return reply(result.code,result.code==='connected'?200:502,
      result.code==='connected'?{cached:result.cached}:{detail:result.detail,...(Number.isInteger(result.providerStatus)?{providerStatus:result.providerStatus}:{})});
  } catch { return reply('authorization_unavailable',503); }
}
export const config={path:'/api/idiq-stage-connection',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:4}};
