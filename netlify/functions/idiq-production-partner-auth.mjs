import {randomBytes} from 'node:crypto';
const HOST='mycreditpilotai.com';
const BASE='https://lbcnaofmoyazdgbdgqoh.supabase.co';
// The public anon key permits user-scoped Auth/RPC only. No service role or production IDIQ secret in source.
const ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxiY25hb2Ztb3lhemRnYmRncW9oIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzNjUwOTYsImV4cCI6MjEwOTk0MTA5Nn0._aWqSvPlgfoZtMjnvIzHgmBOOfqKuwwfoCBHYO0-sB4';
const PROVIDER='https://api.identityiq.com/pif-service/v1/partner-token';
const headers={'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow','Cross-Origin-Resource-Policy':'same-origin'};
const reply=(status,code,extra={})=>new Response(JSON.stringify({code,...extra}),{status,headers:{...headers,'Content-Type':'application/json'}});
async function json(response,cap=65536){
 if(!response.body||Number(response.headers.get('content-length'))>cap)throw Error('invalid');
 const reader=response.body.getReader();const chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>cap){await reader.cancel().catch(()=>{});throw Error('invalid');}chunks.push(value);}
 let d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));if(typeof d==='string')d=JSON.parse(d);return d;
 }finally{reader.releaseLock();}
}
function validToken(d){
 const t=d?.AccessToken??d?.accessToken??d?.access_token;
 const e=Number(d?.ExpiresIn??d?.expiresIn??d?.expires_in);
 return d?.Success!==false&&d?.success!==false&&typeof t==='string'&&t.trim().length>0&&t.length<=16384&&!/[\r\n]/.test(t)&&Number.isInteger(e)&&e>0&&e<=86400;
}
function page(publicKey){
 const nonce=randomBytes(18).toString('base64');
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>CreditPilot AI | Owner production connection</title>
 <style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f2f6fc;color:#14264a;font-family:system-ui,sans-serif}header{background:#fff;border-bottom:1px solid #d9e4f4;padding:20px 24px}header a{font-size:22px;font-weight:800;text-decoration:none;color:#153062}header span{color:#2479f2}main{max-width:620px;margin:44px auto;padding:0 18px}.panel{padding:28px;background:white;border:1px solid #d8e4f3;border-radius:20px;box-shadow:0 12px 32px #10264b0a}h1{font-size:28px;letter-spacing:-.6px;margin:10px 0 12px}p{line-height:1.55;color:#50627e}.tag{font-size:12px;font-weight:750;letter-spacing:1.4px;color:#246bd8}.note{background:#eef4ff;padding:14px;border-radius:10px;color:#173c79;font-size:14px;margin:18px 0}label{display:block;margin:14px 0 6px;font-weight:650}input{width:100%;font:inherit;border:1px solid #b5c9e2;border-radius:9px;padding:13px}button{font:inherit;font-weight:700;border:1px solid #2479f2;border-radius:10px;background:#2479f2;color:white;padding:12px 18px;cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}button.secondary{background:white;color:#2479f2}form button{margin-top:18px;width:100%}.actions{display:flex;gap:10px;flex-wrap:wrap;margin:16px 0}.result{border:1px solid #dce6f3;border-radius:10px;padding:14px;margin:18px 0 0;font-weight:650;min-height:52px;line-height:1.5}.result[data-state="success"]{border-color:#a7ddbb;background:#ecfaf2;color:#14663b}.result[data-state="warning"]{border-color:#e7c987;background:#fff7e5;color:#785314}.small{font-size:13px} [hidden]{display:none!important}footer{font-size:13px;color:#586983;margin:20px 4px}</style></head>
 <body><header><a href="/">CreditPilot <span>AI</span></a></header><main><div class="panel"><div class="tag">OWNER ONLY · PRODUCTION</div><h1>IdentityIQ production connection</h1><p>Verify the live partner API credentials. This diagnostic does not enroll consumers, connect memberships, retrieve credit reports or order services.</p>
 <div class="note">Sign in with your existing verified CreditPilot AI owner account. Never enter your IdentityIQ credentials here.</div>
 <form id="login"><label for="email">Owner email</label><input id="email" type="email" autocomplete="username" required><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><button type="submit" id="signIn">Sign in</button></form>
 <div id="tools" hidden><p>Verified owner session. Credentials are stored on the server only.</p><div class="actions"><button id="check" class="secondary" type="button">Check configuration</button><button id="run" type="button" disabled>Test production authentication</button><button id="signOut" class="secondary" type="button">Sign out</button></div></div>
 <p id="result" class="result" role="status" aria-live="polite">Sign in to begin.</p><p class="small">Production customer services remain disabled until separately approved and verified.</p></div><footer>CreditPilot AI LLC · Restricted integration diagnostic · Revision 4</footer></main>
 <script nonce="${nonce}">
 const BASE=${JSON.stringify(BASE)}, KEY=${JSON.stringify(publicKey)};
 const el=id=>document.getElementById(id);let token=null, ready=false, busy=false;
 function result(message,state=''){el('result').textContent=message;el('result').dataset.state=state;}
 function controls(){el('signIn').disabled=busy;el('check').disabled=busy;el('run').disabled=busy||!ready;el('signOut').disabled=busy;}
 function clearSession(){token=null;ready=false;el('tools').hidden=true;el('login').hidden=false;el('password').value='';controls();}
 async function api(action){
  const r=await fetch('/owner-identityiq-test',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(23000)});
  return {status:r.status,...await r.json()};
 }
 function render(data){
  const messages={ready:'Production credentials are configured. Ready for authentication testing.',partner_authenticated:'IdentityIQ production partner authentication succeeded. No customer information was accessed.',configuration_unavailable:'Production function configuration could not be read. Check the Netlify Functions environment.',not_configured:'Production partner credentials are missing from the Functions environment. Verify the two production variables in Netlify.',stage_credentials_detected:'The production variables match the staging credentials. Check your Production context.',partner_rejected:'IdentityIQ rejected production authentication. Verify the production credentials or ask IdentityIQ support.',provider_rate_limited:'IdentityIQ rate limited the connection. Wait before retrying.',provider_unavailable:'IdentityIQ production authentication did not finish successfully. No customer data was requested.',unexpected_response:'IdentityIQ returned an unexpected authentication response. No customer data was requested.',authorization_unavailable:'Owner authorization could not be verified.',owner_required:'This verified account is not authorized for the owner diagnostic.',login_required:'Sign in again.',not_available:'The diagnostic is not available in this environment.'};
  ready=['ready','partner_authenticated','partner_rejected','provider_rate_limited','provider_unavailable','unexpected_response'].includes(data.code);
  const missing=Array.isArray(data.missing)?data.missing.filter(k=>['IDIQ_PROD_PARTNER_ID','IDIQ_PROD_PARTNER_SECRET'].includes(k)):[];
  const message=data.code==='not_configured'&&missing.length?'Missing from the production Functions environment: '+missing.join(', ')+'. Check these Netlify variables and redeploy.':messages[data.code];
  result(message||'Unable to complete the diagnostic.',data.code==='partner_authenticated'||data.code==='ready'?'success':'warning');
  if(['owner_required','login_required'].includes(data.code))clearSession();else if(!['authorization_unavailable','not_available'].includes(data.code)){el('login').hidden=true;el('tools').hidden=false;}
 }
 el('login').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;controls();result('Verifying owner account…');try{
  const email=el('email').value.trim();let password=el('password').value;el('password').value='';
  const r=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});password='';
  if(!r.ok)throw Error('login');const d=await r.json();if(typeof d.access_token!=='string'||!d.access_token)throw Error('login');token=d.access_token;
  render(await api('status'));
 }catch{clearSession();result('Sign-in or owner verification could not finish. Check your account and try again.','warning');}finally{busy=false;controls();}});
 async function action(a){if(busy||!token||a==='test'&&!ready)return;busy=true;controls();result(a==='test'?'Testing production partner authentication…':'Checking production configuration…');try{render(await api(a));}catch{result('Connection could not finish. No customer information was requested.','warning');}finally{busy=false;controls();}}
 el('check').addEventListener('click',()=>void action('status'));el('run').addEventListener('click',()=>void action('test'));
 el('signOut').addEventListener('click',async()=>{if(busy)return;busy=true;controls();try{if(token)await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)});}catch{}finally{busy=false;clearSession();result('Signed out.');}});
 </script></body></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' ${BASE}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`}});
}
export function createHandler({env,request=fetch,publicKey=ANON}){
 return async(req,context)=>{
  const u=new URL(req.url);
  if(u.protocol!=='https:'||u.hostname!==HOST||context?.deploy?.context!=='production'||u.search)return reply(404,'not_available');
  if(req.method==='GET')return page(publicKey);
  if(req.method!=='POST')return reply(405,'invalid_request');
  if(req.headers.get('origin')&&req.headers.get('origin')!==u.origin)return reply(403,'invalid_request');
  const auth=req.headers.get('authorization');
  if(!auth||auth.length>8192||!/^Bearer [^\s]+$/.test(auth))return reply(401,'login_required');
  let action;try{const raw=await req.text();if(raw.length>80)throw Error();const b=JSON.parse(raw);if(Object.keys(b).length!==1||!['status','test'].includes(b.action))throw Error();action=b.action;}catch{return reply(400,'invalid_request');}
  const overall=AbortSignal.timeout(20000);
  const call=(url,options={})=>request(url,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.any([overall,AbortSignal.timeout(8000)])});
  const ah={apikey:publicKey,Authorization:auth,'Content-Type':'application/json'};
  try{
   const user=await call(BASE+'/auth/v1/user',{headers:ah});
   if(!user.ok)return reply(401,'login_required');const identity=await json(user);
   if(!identity?.email_confirmed_at||typeof identity.id!=='string')return reply(401,'login_required');
   const role=await call(BASE+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers:ah,body:'{}'});
   if(!role.ok)return reply(503,'authorization_unavailable');
   if(await json(role)!==true)return reply(403,'owner_required');
  }catch{return reply(503,'authorization_unavailable');}
  let id,secret,stageId,stageSecret;
  try {id=env('IDIQ_PROD_PARTNER_ID');secret=env('IDIQ_PROD_PARTNER_SECRET');stageId=env('IDIQ_STAGE_PARTNER_ID');stageSecret=env('IDIQ_STAGE_PARTNER_SECRET');}
  catch {return reply(200,'configuration_unavailable');}
  // Application-level outcomes use 200 only after verified owner authorization,
  // so a platform error page cannot obscure the redacted diagnostic result.
  const missing=[];if(!id?.trim())missing.push('IDIQ_PROD_PARTNER_ID');if(!secret?.trim())missing.push('IDIQ_PROD_PARTNER_SECRET');
  if(missing.length)return reply(200,'not_configured',{missing});
  if(id===stageId&&secret===stageSecret)return reply(200,'stage_credentials_detected');
  if(action==='status')return reply(200,'ready');
  // The sole possible provider request: no membership token, member number, credit data or enrollment.
  try{
   const r=await call(PROVIDER,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({PartnerId:id,PartnerSecret:secret})});
   if([400,401,403].includes(r.status))return reply(200,'partner_rejected',{providerStatus:r.status});
   if(r.status===429)return reply(200,'provider_rate_limited',{providerStatus:r.status});
   if(r.status!==200)return reply(200,'provider_unavailable',{providerStatus:r.status});
   const d=await json(r);if(!validToken(d))return reply(200,'unexpected_response');
   // Discard the token: it is never returned, stored or used to access any member data.
   return reply(200,'partner_authenticated');
  }catch{return reply(200,'provider_unavailable');}
 };
}
export default createHandler({env:k=>Netlify.env.get(k)});
export const config={path:'/owner-identityiq-test',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:8}};
