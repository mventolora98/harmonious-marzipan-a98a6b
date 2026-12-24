// Read-only report retrieval for a single provider-confirmed FICTIONAL staging membership.
// Never enroll, verify identity questions, refresh/order reports, store data, or send data to AI.
const HOST='development--harmonious-marzipan-a98a6b.netlify.app';
const API='https://api-stage.identityiq.com/pif-service/v1';
const AGREEMENT_VERSION='dev-2026-12-19-v1';
const SMALL_LIMIT=64*1024;
const REPORT_LIMIT=4*1024*1024;
const reply=(code,status=200,details={})=>new Response(JSON.stringify({code,...details}),{
 status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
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
 return token;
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
function summarizeJson(data){
 if(!data||typeof data!=='object'||data?.success===false||data?.Success===false||
   Object.hasOwn(data,'error')||Object.hasOwn(data,'Error'))throw new SafeFailure('invalid_response','report');
 const rootKind=Array.isArray(data)?'array':'object';
 const topLevelEntries=Array.isArray(data)?data.length:Object.keys(data).length;
 if(topLevelEntries===0)throw new SafeFailure('report_unavailable','report');
 // Deliberately disclose only bounded structural information. No report values, field names,
 // report identifiers, tradeline details, membership number, or provider response body.
 const pending=[[data,0]];let explored=0,maxDepth=0;
 while(pending.length){
  const [node,depth]=pending.pop();
  if(++explored>100000||depth>100)throw new SafeFailure('response_too_large','report');
  if(node!==null&&typeof node==='object'){
   maxDepth=Math.max(maxDepth,depth);
   for(const value of Object.values(node))pending.push([value,depth+1]);
  }
 }
 return {rootKind,topLevelEntries,structureDepth:maxDepth};
}
export default async function(req){
 const url=new URL(req.url);
 if(url.hostname!==HOST)return reply('not_found',404);
 if(req.method!=='POST')return reply('method_not_allowed',405);
 if(url.search||req.body!==null)return reply('invalid_request',400);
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
  // This configured membership is the only possible member; callers cannot supply identifiers.
  const partner=parseToken(await provider('/partner-token','partner',overall,undefined,{PartnerId:id,PartnerSecret:secret}),'partner');
  const memberToken=parseToken(await provider('/member-token','member',overall,partner,{MembershipNo:member}),'member');
  // Provider enforces active ShareView consent and completed bureau verification. Check
  // metadata first and refuse to proceed without an existing report. Never place an order.
  const metadata=await provider('/credit-report/metadata','metadata',overall,memberToken);
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw new SafeFailure('invalid_response','metadata');
  const hasReportId=Object.hasOwn(metadata,'ReportId')||Object.hasOwn(metadata,'reportId')||Object.hasOwn(metadata,'report_id');
  if(!hasReportId)throw new SafeFailure('invalid_response','metadata');
  const reportId=metadata.ReportId??metadata.reportId??metadata.report_id;
  if(reportId==null||reportId==='')throw new SafeFailure('report_unavailable','metadata');
  if(typeof reportId!=='string'||!reportId.trim())throw new SafeFailure('invalid_response','metadata');
  const report=await provider('/credit-report','report',overall,memberToken,undefined,REPORT_LIMIT);
  const summary=summarizeJson(report);
  return reply('report_json_received',200,{metadataConfirmed:true,summary});
 }catch(error){
  if(error instanceof SafeFailure)return reply(error.code,error.status,{step:error.step,...(Number.isInteger(error.providerStatus)?{providerStatus:error.providerStatus}:{})});
  return reply('authorization_unavailable',503);
 }
}
export const config={path:'/api/idiq-stage-test-report',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:2}};
