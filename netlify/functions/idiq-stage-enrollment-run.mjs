import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
const HOST='development--harmonious-marzipan-a98a6b.netlify.app';
const API='https://api-stage.identityiq.com/pif-service/v1';
const DATABASE='https://lbcnaofmoyazdgbdgqoh.supabase.co';
const VERSION='dev-2026-12-19-v1';
const SLOT='creditpilot:idiq-staging:fixture-1:v1';
const key=(secret,purpose)=>createHmac('sha256',secret).update(SLOT+':'+purpose).digest();
export function seal(value,secret,purpose){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(secret,purpose),iv);
 c.setAAD(Buffer.from(SLOT+':'+purpose));
 return Buffer.concat([iv,c.update(JSON.stringify(value),'utf8'),c.final(),c.getAuthTag()]).toString('base64url');
}
export function unseal(value,secret,purpose){
 const b=Buffer.from(value,'base64url');
 if(b.length<29||b.length>5000)throw Error('ciphertext');
 const c=createDecipheriv('aes-256-gcm',key(secret,purpose),b.subarray(0,12));
 c.setAAD(Buffer.from(SLOT+':'+purpose));c.setAuthTag(b.subarray(-16));
 return JSON.parse(Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString('utf8'));
}
const reply=(status,code,more={})=>new Response(JSON.stringify({code,...more}),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
class Failure extends Error {constructor(code,status=502){super(code);this.code=code;this.status=status;}}
async function boundedJson(r,limit=65536){
 if(!r.body)throw new Failure('unexpected_response');
 const n=Number(r.headers.get('content-length'));if(n>limit)throw new Failure('unexpected_response');
 const reader=r.body.getReader();let size=0;const chunks=[];
 try{while(true){let {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});throw new Failure('unexpected_response');}chunks.push(value);}
 let result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));if(typeof result==='string')result=JSON.parse(result);return result;
 }catch{throw new Failure('unexpected_response');}finally{reader.releaseLock();}
}
const token=d=>{const t=d?.AccessToken??d?.accessToken??d?.access_token;const e=Number(d?.ExpiresIn??d?.expiresIn??d?.expires_in);if(d?.Success===false||d?.success===false||typeof t!=='string'||!t.trim()||t.length>16384||/[\r\n]/.test(t)||!Number.isInteger(e)||e<1||e>86400)throw new Failure('unexpected_response');return t;};
const memberNo=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
function fixtureOk(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const required=['Email','FirstName','LastName','Ssn','BirthDate','OfferCode','PlanCode','Street','City','State','Zip'];
 if(Object.keys(v).some(k=>!required.includes(k)&&k!=='MiddleNameInitial')||required.some(k=>typeof v[k]!=='string'||!v[k].trim()))return false;
 return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.Email)&&/^[A-Za-z'-]{1,15}$/.test(v.FirstName)&&/^[A-Za-z'-]{1,15}$/.test(v.LastName)&&/^\d{9}$/.test(v.Ssn)&&/^\d{2}\/\d{2}\/\d{4}$/.test(v.BirthDate)&&/^\d{5}$/.test(v.Zip)&&/^[A-Z]{2}$/.test(v.State)&&v.Street.length<=50&&v.City.length<=30&&(!v.MiddleNameInitial||/^[A-Za-z]$/.test(v.MiddleNameInitial));
}
export function createHandler({env,request=fetch}){
 return async (req,context)=>{
  const url=new URL(req.url);
  if(url.protocol!=='https:'||url.hostname!==HOST||context?.deploy?.context!=='branch-deploy')return reply(404,'not_available');
  if(req.method!=='POST'||url.search)return reply(400,'invalid_request');
  const origin=req.headers.get('origin');if(origin&&origin!==url.origin)return reply(403,'invalid_request');
  const authorization=req.headers.get('authorization');if(!authorization||!/^Bearer [^\s]+$/.test(authorization)||authorization.length>8192)return reply(401,'login_required');
  let action;try{const raw=await req.text();if(raw.length>80)throw Error();const body=JSON.parse(raw);if(Object.keys(body).length!==1||!['status','enroll','check','report'].includes(body.action))throw Error();action=body.action;}catch{return reply(400,'invalid_request');}
  const anon=env('SUPABASE_ANON_KEY'),service=env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY');
  const partnerId=env('IDIQ_STAGE_PARTNER_ID'),secret=env('IDIQ_STAGE_PARTNER_SECRET');
  if(env('SUPABASE_URL')?.replace(/\/$/,'')!==DATABASE||!anon||!service||service===anon)return reply(503,'storage_not_configured');
  const overall=AbortSignal.timeout(40000);
  const call=(dest,init={})=>request(dest,{...init,cache:'no-store',redirect:'error',signal:AbortSignal.any([overall,AbortSignal.timeout(9000)])});
  const userHeaders={apikey:anon,Authorization:authorization,'Content-Type':'application/json'};
  let claimed=false,actor=null;
  const svcHeaders={apikey:service,'Content-Type':'application/json',...(service.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+service})};
  const rpc=async(a,receipt=null)=>{
   const r=await call(DATABASE+'/rest/v1/rpc/creditpilot_stage_fixture_run',{method:'POST',headers:svcHeaders,body:JSON.stringify({p_action:a,p_actor:actor,p_receipt:receipt})});
   if(!r.ok)throw new Failure('storage_unavailable',503);return boundedJson(r);
  };
  const provider=async(path,step,auth,body,limit=65536)=>{
   const r=await call(API+path,{method:body===undefined?'GET':'POST',headers:{Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
   if(r.status!==200)throw new Failure(step==='enroll'?'enrollment_rejected':step==='partner'?'partner_rejected':r.status===401||r.status===403?'provider_access_denied':'provider_unavailable');
   return boundedJson(r,limit);
  };
  try{
   const u=await call(DATABASE+'/auth/v1/user',{headers:userHeaders});
   if(!u.ok)return reply(401,'login_required');const user=await boundedJson(u);
   if(!user?.email_confirmed_at||typeof user.id!=='string')return reply(401,'login_required');
   const owner=await call(DATABASE+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers:userHeaders,body:'{}'});
   if(!owner.ok||await boundedJson(owner)!==true)return reply(403,'owner_required');
   const a=await call(DATABASE+'/rest/v1/rpc/creditpilot_preview_onboarding_status',{method:'POST',headers:userHeaders,body:'{}'});
   if(!a.ok)return reply(503,'authorization_unavailable');const ack=(await boundedJson(a))?.[0];
   if(ack?.version!==VERSION||!ack.acknowledged_at)return reply(403,'agreement_required');
   actor=user.id;
   if(!partnerId||!secret)return reply(503,'partner_not_configured');
   const record=await rpc('read');
   if(record.state==='not_configured'||record.state==='reserved_other')return reply(409,record.state);
   if(action==='status'){
    if(record.state==='ready'){try{if(!fixtureOk(unseal(record.fixture,secret,'fixture')))throw Error();}catch{return reply(503,'fixture_decryption_failed');}}
    return reply(200,record.state);
   }
   if(action==='enroll'){
    if(record.state!=='ready')return reply(409,record.state);
    let fixture;try{fixture=unseal(record.fixture,secret,'fixture');if(!fixtureOk(fixture))throw Error();}catch{return reply(503,'fixture_decryption_failed');}
    // Get token before claiming the irreversible enrollment attempt.
    const pt=token(await provider('/partner-token','partner',null,{PartnerId:partnerId,PartnerSecret:secret}));
    const lock=await rpc('claim');if(lock.claimed!==true)return reply(409,lock.state);
    claimed=true;
    // Only the provider-supplied encrypted staging fixture, never browser-entered PII.
    const enrolled=await provider('/enrollment/enroll','enroll',pt,{...fixture,BypassBureauAuth:false});
    if(!memberNo(enrolled?.MembershipNo)||enrolled?.Success===false||enrolled?.success===false)throw new Failure('unexpected_enrollment_response');
    const saved=await rpc('save',seal({membership:enrolled.MembershipNo},secret,'receipt'));
    if(saved.state!=='enrolled')throw new Failure('storage_unavailable',503);claimed=false;
    return reply(200,'enrolled');
   }
   if(record.state!=='enrolled')return reply(409,record.state);
   let membership;try{membership=unseal(record.receipt,secret,'receipt').membership;if(!memberNo(membership))throw Error();}catch{return reply(503,'receipt_decryption_failed');}
   const pt=token(await provider('/partner-token','partner',null,{PartnerId:partnerId,PartnerSecret:secret}));
   const mt=token(await provider('/member-token','member',pt,{MembershipNo:membership}));
   const status=await provider('/enrollment/member-status','status',mt);
   if(!status||typeof status!=='object'||Array.isArray(status)||status.Success===false||status.success===false||status.MembershipNo!==membership)return reply(502,'member_status_unverified',{memberToken:true});
   if(action==='check')return reply(200,'member_verified');
   // Provider must enforce bureau authentication and ShareView. Never order or refresh.
   const md=await provider('/credit-report/metadata','metadata',mt);
   const reportId=md?.ReportId??md?.reportId??md?.report_id;
   if(typeof reportId!=='string'||!reportId.trim())return reply(200,'no_report_on_file');
   const report=await provider('/credit-report','report',mt,undefined,4*1024*1024);
   if(!report||typeof report!=='object'||!Object.keys(report).length||report.Error||report.error||report.Success===false||report.success===false)return reply(502,'unexpected_response');
   return reply(200,'report_json_received',{memberToken:true,metadataConfirmed:true});
  }catch(e){
   // An ambiguous enrollment must NEVER be retried automatically.
   if(claimed){try{await rpc('uncertain');}catch{}return reply(502,'reconciliation_required');}
   return reply(e instanceof Failure?e.status:502,e instanceof Failure?e.code:'stage_unavailable');
  }
 };
}
export default createHandler({env:k=>Netlify.env.get(k)});
export const config={path:'/api/idiq-stage-enrollment-run',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:5}};
