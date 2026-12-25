// Owner-only stage MFE: fixed provider-confirmed fictional membership; no live consumer data or report ordering.
import {randomBytes} from 'node:crypto';
const HOST='development--harmonious-marzipan-a98a6b.netlify.app';
const API='https://api-stage.identityiq.com/pif-service/v1';
const AGREEMENT_VERSION='dev-2026-12-19-v1';
const SMALL_LIMIT=64*1024;
const reply=(code,status=200,details={})=>new Response(JSON.stringify({code,...details}),{
 status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}
});
class SafeFailure extends Error {
 constructor(code,step,status=502,providerStatus){super(code);this.code=code;this.step=step;this.status=status;this.providerStatus=providerStatus;}
}
function rejectProvider(response,step){
 const status=response.status;
 const code=status===401||status===403?'provider_access_denied':
  status===404?(step==='member'?'membership_not_found':'report_unavailable'):
  status===429?'provider_rate_limited':status===400&&step==='partner'?'partner_rejected':'provider_unavailable';
 throw new SafeFailure(code,step,502,status);
}
async function readJson(response,limit,step){
 if(response.status!==200)rejectProvider(response,step);
 const size=Number(response.headers.get('content-length'));
 if(Number.isFinite(size)&&size>limit)throw new SafeFailure('response_too_large',step);
 if(!response.body)throw new SafeFailure('invalid_response',step);
 const reader=response.body.getReader();
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,raw='';
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>limit){await reader.cancel().catch(()=>{});throw new SafeFailure('response_too_large',step);}
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
 }catch(error){
  if(error instanceof SafeFailure)throw error;
  throw new SafeFailure(error?.name==='TimeoutError'||error?.name==='AbortError'?'provider_timeout':'invalid_response',step);
 }finally{reader.releaseLock();}
 try{
  let json=JSON.parse(raw);
  // The published report endpoint returns a JSON-encoded string.
  if(typeof json==='string')json=JSON.parse(json);
  return json;
 }catch{throw new SafeFailure('invalid_response',step);}
}
function parseToken(data,step){
 const token=data?.AccessToken??data?.accessToken??data?.access_token;
 const raw=data?.ExpiresIn??data?.expiresIn??data?.expires_in;
 const expiry=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):raw;
 if(data?.success===false||data?.Success===false||typeof token!=='string'||!token.trim()||token.length>16384||/[\r\n]/.test(token)||
 !Number.isInteger(expiry)||expiry<=0||expiry>86400)throw new SafeFailure('invalid_response',step);
 return {token,expiry};
}
async function provider(path,step,signal,token,body,limit=SMALL_LIMIT){
 const headers={Accept:'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 if(body!==undefined)headers['Content-Type']='application/json';
 let response;
 try{
  response=await fetch(API+path,{method:body===undefined?'GET':'POST',headers,
   ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),redirect:'manual',cache:'no-store'});
 }catch(error){throw new SafeFailure(error?.name==='TimeoutError'||error?.name==='AbortError'?'provider_timeout':'provider_unavailable',step);}
 return readJson(response,limit,step);
}

const VIEWER_SCRIPT='https://storage.googleapis.com/idiq-micro-stage/web-api/idiq-credit-report/index.js';
const VIEWER_CDN='https://storage.googleapis.com/idiq-micro-stage/';
function safeScriptValue(value){
 return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'));
}
function viewer(token,expiry){
 const nonce=randomBytes(18).toString('base64');
 // Opaque-origin iframe: provider script cannot read or change the CreditPilot parent.
 // Only the documented stage API and stage asset tree are reachable; no live endpoints.
 // The MFE itself is a provider component. No report/order/refresh API is called by this handler.
 const csp=[
  "default-src 'none'",
  "script-src 'nonce-"+nonce+"' "+VIEWER_CDN,
  "style-src 'unsafe-inline' "+VIEWER_CDN,
  "connect-src https://api-stage.identityiq.com "+VIEWER_CDN,
  "img-src data: blob: "+VIEWER_CDN+" https://api-stage.identityiq.com",
  "font-src data: "+VIEWER_CDN,
  "worker-src 'none'","frame-src 'none'","object-src 'none'",
  "base-uri 'none'","form-action 'none'"
 ].join('; ');
 const maxSeconds=Math.min(300,Math.max(1,expiry-5));
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8">'+
  '<meta http-equiv="Content-Security-Policy" content="'+csp+'">'+
  '<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>IdentityIQ staging viewer</title><style>body{margin:0;padding:12px;min-width:0;color:#102044;font:14px system-ui,sans-serif;background:#fff}#stage-status{margin:0 0 12px;padding:10px;border:1px solid #d9e4f2;border-radius:8px;background:#f5f8fd}idiq-credit-report{display:block;min-width:0}</style></head>'+
  '<body><p id="stage-status" role="status">Loading IdentityIQ’s staging component…</p><idiq-credit-report></idiq-credit-report>'+
  '<script nonce="'+nonce+'">'+
  'window.IDIQ_CREDIT_REPORT_CONFIG={jwtToken:'+safeScriptValue(token)+'};'+
  'const status=document.getElementById("stage-status");'+
  'const report=(code)=>parent.postMessage({type:"creditpilot-idiq-stage-viewer",code},'+safeScriptValue('https://'+HOST)+');'+
  'const script=document.createElement("script");script.src='+safeScriptValue(VIEWER_SCRIPT)+';script.async=true;script.referrerPolicy="no-referrer";'+
  'let finished=false;const loader=setTimeout(()=>{if(!finished){status.textContent="The component has not registered yet. Close and retry, or ask IdentityIQ about staging browser access.";report("component_timeout");}},20000);'+
  'script.onerror=()=>{finished=true;clearTimeout(loader);status.textContent="IdentityIQ’s staging component could not load.";report("script_error");};'+
  'script.onload=()=>{report("script_loaded");customElements.whenDefined("idiq-credit-report").then(()=>{finished=true;clearTimeout(loader);status.textContent="Staging component registered. Check whether the report appears below. Do not use refresh or order controls.";report("component_ready");});};'+
  'let warned=false;document.addEventListener("securitypolicyviolation",()=>{if(!warned){warned=true;report("resource_blocked");}});'+
  'document.head.append(script);'+
  'setTimeout(()=>{document.body.replaceChildren();const p=document.createElement("p");p.textContent="The preview session has ended. Reopen from the Owner Console.";document.body.append(p);report("expired");},'+String(maxSeconds*1000)+');'+
  '</script></body></html>';
 return new Response(html,{status:200,headers:{
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
  'X-Preview-Seconds':String(maxSeconds)
 }});
}
export default async function(req){
 const url=new URL(req.url);
 if(url.hostname!==HOST||url.protocol!=='https:')return reply('not_found',404);
 if(req.method!=='POST')return reply('method_not_allowed',405);
 if(url.search||req.body!==null)return reply('invalid_request',400);
 const origin=req.headers.get('origin');
 if(origin&&origin!=='https://'+HOST)return reply('invalid_request',403);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply('login_required',401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY');
 if(!base||!key)return reply('authorization_unavailable',503);
 const overall=AbortSignal.timeout(26000);
 try{
  const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
  const signal=()=>AbortSignal.any([overall,AbortSignal.timeout(5000)]);
  const u=await fetch(base+'/auth/v1/user',{headers,redirect:'error',signal:signal()});
  if(!u.ok||!(await u.json())?.email_confirmed_at)return reply('login_required',401);
  const o=await fetch(base+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers,body:'{}',redirect:'error',signal:signal()});
  if(!o.ok)return reply('authorization_unavailable',503);
  if(await o.json()!==true)return reply('owner_required',403);
  const a=await fetch(base+'/rest/v1/rpc/creditpilot_preview_onboarding_status',{method:'POST',headers,body:'{}',redirect:'error',signal:signal()});
  if(!a.ok)return reply('authorization_unavailable',503);
  const receipt=(await a.json())?.[0];
  if(receipt?.version!==AGREEMENT_VERSION||!receipt.acknowledged_at)return reply('agreement_required',403);
  const id=Netlify.env.get('IDIQ_STAGE_PARTNER_ID'),secret=Netlify.env.get('IDIQ_STAGE_PARTNER_SECRET');
  const member=Netlify.env.get('IDIQ_STAGE_TEST_MEMBERSHIP_NO')?.trim();
  const confirmed=Netlify.env.get('IDIQ_STAGE_TEST_FIXTURE_CONFIRMED')==='true';
  if(!id?.trim()||!secret?.trim())return reply('partner_not_configured',503);
  if(!confirmed||!member)return reply('fixture_not_configured',503);
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(member))return reply('fixture_invalid',503);
  const partner=parseToken(await provider('/partner-token','partner',overall,undefined,{PartnerId:id,PartnerSecret:secret}),'partner');
  const memberIssued=Date.now();
  const membership=parseToken(await provider('/member-token','member',overall,partner.token,{MembershipNo:member}),'member');
  const metadata=await provider('/credit-report/metadata','metadata',overall,membership.token);
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw new SafeFailure('invalid_response','metadata');
  const hasReportId=Object.hasOwn(metadata,'ReportId')||Object.hasOwn(metadata,'reportId')||Object.hasOwn(metadata,'report_id');
  if(!hasReportId)throw new SafeFailure('invalid_response','metadata');
  const reportId=metadata.ReportId??metadata.reportId??metadata.report_id;
  if(reportId==null||reportId==='')throw new SafeFailure('report_unavailable','metadata');
  if(typeof reportId!=='string'||!reportId.trim())throw new SafeFailure('invalid_response','metadata');
  // Provider continues to enforce bureau verification and ShareView in the MFE.
  // The only credential passed to the isolated component is the stage member token.
  const remaining=membership.expiry-Math.ceil((Date.now()-memberIssued)/1000);
  if(remaining<=10)throw new SafeFailure('invalid_response','member');
  return viewer(membership.token,remaining);
 }catch(error){
  if(error instanceof SafeFailure)return reply(error.code,error.status,{step:error.step,...(Number.isInteger(error.providerStatus)?{providerStatus:error.providerStatus}:{})});
  return reply('authorization_unavailable',503);
 }
}
export const config={path:'/api/idiq-stage-mfe-viewer',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:2}};
