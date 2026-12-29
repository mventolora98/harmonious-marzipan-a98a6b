// Production-only, single owner test account. No enrollment, report content,
// report order or refresh, credential disclosure, or persistent provider tokens.
const API = 'https://api.identityiq.com/pif-service/v1';
const response = (status, code) => new Response(JSON.stringify({code}), {
  status, headers: {'Content-Type':'application/json','Cache-Control':'private, no-store, max-age=0',
    'Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Cross-Origin-Resource-Policy':'same-origin'}
});
class PrecheckError extends Error {
  constructor(code, status=502) { super(code); this.code=code; this.status=status; }
}
async function readJson(res) {
  const limit=65536;
  const claimed=Number(res.headers.get('content-length'));
  if(claimed>limit || !res.body) throw new PrecheckError('unexpected_response');
  const reader=res.body.getReader(); let size=0, raw='';
  const decoder=new TextDecoder('utf-8',{fatal:true});
  try {
    while(true){
      const {done,value}=await reader.read(); if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel().catch(()=>{});throw new PrecheckError('unexpected_response');}
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    const data=JSON.parse(raw);
    return typeof data==='string'?JSON.parse(data):data;
  } catch(e) {
    if(e instanceof PrecheckError)throw e;
    throw new PrecheckError('unexpected_response');
  } finally {reader.releaseLock();}
}
const token = (d) => {
  const t=d?.AccessToken??d?.accessToken??d?.access_token;
  const expiry=Number(d?.ExpiresIn??d?.expiresIn??d?.expires_in);
  if(d?.Success===false||d?.success===false||typeof t!=='string'||!t.trim()||t.length>16384||/[\r\n]/.test(t)||!Number.isInteger(expiry)||expiry<=0||expiry>86400)
    throw new PrecheckError('unexpected_response');
  return t;
};
export function createHandler({getEnv, request=fetch}){
  return async function(req,context){
    const url=new URL(req.url);
    const host=getEnv('IDIQ_PRODUCTION_HOST')?.trim();
    // Deployment context is platform supplied, not a client header.
    if(context?.deploy?.context!=='production'||url.protocol!=='https:'||!host||url.hostname!==host)
      return response(404,'not_available');
    if(req.method!=='POST')return response(405,'method_not_allowed');
    if(url.search||req.body!==null)return response(400,'invalid_request');
    const origin=req.headers.get('origin');
    if(origin&&origin!==url.origin)return response(403,'invalid_request');
    if(getEnv('IDIQ_LIVE_PRECHECK_APPROVED')!=='true')return response(503,'not_enabled');
    const authorization=req.headers.get('authorization');
    if(!authorization||!/^Bearer [^\s]+$/.test(authorization))return response(401,'login_required');
    const base=getEnv('SUPABASE_URL'),anon=getEnv('SUPABASE_ANON_KEY'),ownerId=getEnv('IDIQ_LIVE_OWNER_USER_ID');
    if(!base||!anon||!ownerId)return response(503,'not_configured');
    const overall=AbortSignal.timeout(24000);
    const call=async (dest,init={})=>request(dest,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.any([overall,AbortSignal.timeout(6000)])});
    const authHeaders={apikey:anon,Authorization:authorization,'Content-Type':'application/json'};
    try {
      const userRes=await call(base+'/auth/v1/user',{headers:authHeaders});
      if(!userRes.ok)return response(401,'login_required');
      const user=await readJson(userRes);
      // Server-verified identity, not an arbitrary member/user ID from a browser.
      if(!user?.email_confirmed_at||user.id!==ownerId)return response(403,'owner_required');
      const roleRes=await call(base+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',body:'{}',headers:authHeaders});
      if(!roleRes.ok)return response(503,'authorization_unavailable');
      if(await readJson(roleRes)!==true)return response(403,'owner_required');
      // A documented provider-approved mapping and current consent must exist.
      // Preview acknowledgement is NOT production authorization.
      const partnerId=getEnv('IDIQ_PROD_PARTNER_ID'),partnerSecret=getEnv('IDIQ_PROD_PARTNER_SECRET');
      const member=getEnv('IDIQ_LIVE_OWNER_MEMBERSHIP_NO')?.trim();
      if(!partnerId||!partnerSecret||!member||!getEnv('IDIQ_LIVE_OWNER_AUTHORIZATION_CONFIRMED')||
         getEnv('IDIQ_LIVE_OWNER_AUTHORIZATION_CONFIRMED')!=='true'||!/^[A-Za-z0-9_-]{1,80}$/.test(member))
        return response(503,'not_configured');
      const provider=async(path,step,auth,body)=>{
        const headers={Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{})};
        const r=await call(API+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});
        if(r.status===401||r.status===403)throw new PrecheckError(step==='partner'?'partner_rejected':'provider_access_denied',502);
        if(r.status===404)throw new PrecheckError(step==='member'?'membership_not_found':'report_unavailable',502);
        if(r.status===429)throw new PrecheckError('provider_rate_limited',502);
        if(r.status!==200)throw new PrecheckError('provider_unavailable',502);
        return readJson(r);
      };
      const pt=token(await provider('/partner-token','partner',null,{PartnerId:partnerId,PartnerSecret:partnerSecret}));
      const mt=token(await provider('/member-token','member',pt,{MembershipNo:member}));
      const md=await provider('/credit-report/metadata','metadata',mt);
      if(!md||typeof md!=='object'||Array.isArray(md)||!(Object.hasOwn(md,'ReportId')||Object.hasOwn(md,'reportId')||Object.hasOwn(md,'report_id')))
        throw new PrecheckError('unexpected_response');
      const report=md.ReportId??md.reportId??md.report_id;
      if(report==null||report==='')return response(200,'no_report_on_file');
      if(typeof report!=='string'||!report.trim())throw new PrecheckError('unexpected_response');
      // A metadata result is not proof of ongoing consent or report retrieval.
      // Never expose report identifiers or claim that a report has been imported.
      return response(200,'existing_report_metadata_available');
    } catch(e) {
      if(e instanceof PrecheckError)return response(e.status,e.code);
      return response(502,'precheck_unavailable');
    }
  };
}
export default createHandler({getEnv:key=>Netlify.env.get(key)});
export const config={path:'/api/idiq-live-precheck',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:2}};
