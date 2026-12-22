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
        signal:AbortSignal.timeout(8000),redirect:'error'
      });
      if ([400,401,403].includes(response.status)) return {code:'invalid_credentials'};
      if (!response.ok) return {code:'provider_unavailable'};
      const data = await response.json();
      if (typeof data?.AccessToken!=='string' || !data.AccessToken.trim() ||
          !Number.isFinite(data.ExpiresIn) || data.ExpiresIn<=60 || data.ExpiresIn>3600) return {code:'provider_unavailable'};
      // Cache only successful authentication metadata, not the provider access token.
      cache = {fingerprint,until:Date.now()+(data.ExpiresIn-60)*1000};
      return {code:'connected',cached:false};
    } catch { return {code:'provider_unavailable'}; }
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
      result.code==='connected'?{cached:result.cached}:{});
  } catch { return reply('authorization_unavailable',503); }
}
export const config={path:'/api/idiq-stage-connection',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:4}};
