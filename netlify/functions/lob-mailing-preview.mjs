// Development sandbox only. The reviewed sample template is reproduced server-side;
// neither customer data, arbitrary HTML nor a real destination is accepted.
const phase1Targets=Object.freeze({
 freeze:Object.freeze({innovis:'Innovis',lexis:'LexisNexis Risk Solutions',sage:'SageStream',chex:'ChexSystems',nctue:'NCTUE',factor:'FactorTrust',clarity:'Clarity Services'}),
 correction:Object.freeze({equifax:'Equifax',experian:'Experian',transunion:'TransUnion'}),
 dispute:Object.freeze({equifax:'Equifax',experian:'Experian',transunion:'TransUnion'})
});
function phase1Letter(type,target){
 if(!Object.hasOwn(phase1Targets,type)||!Object.hasOwn(phase1Targets[type],target))return null;
 const company=phase1Targets[type][target];
 const header=['FICTIONAL PREVIEW — NOT FOR MAILING','CreditPilot AI LLC · Sample correspondence','To: '+company+' — Consumer Assistance','Consumer: Fictional example; no identifying information included.',''].join('\n');
 const body=type==='dispute'
 ? ['Subject: Sample review of an inaccurate payment status','','In this fictional example, an account shows a late payment that is inconsistent with the example consumer’s payment record. We would request an investigation of the specific reporting entry and correction only if it is inaccurate or incomplete.','','[Identify the exact disputed entry and verify the evidence before drafting any actual request.]','','Please provide the investigation result through the applicable secure channel.'].join('\n')
 : type==='freeze'
 ? ['Subject: Sample security-freeze request','', 'We would like to assist the fictional consumer with placing a security freeze for identity protection. Before any real request is sent, we must verify that the reporting company accepts requests prepared or submitted by an authorized representative and obtain any required authorization, signatures and verification.', '', '[Provider-approved request form and required verification would be attached only after review.]', '', 'Please confirm any required procedure and, after a valid authorized request, provide confirmation through the applicable secure channel.'].join('\n')
 : ['Subject: Sample correction of inaccurate personal information','', 'The fictional report contains a mailing address the example consumer has confirmed is not theirs. We would request a review of that specific item and correction if determined inaccurate or incomplete. Accurate information would not be disputed.', '', '[Identify the disputed entry, correct information, and supporting evidence after verification.]', '', 'Please provide the investigation result through the applicable secure channel.'].join('\n');
 return header+'\n'+body+'\n\nCreditPilot AI LLC — fictional representative draft\nNo signature, address, consumer data, request or mailing was created.';
}

const DEV_HOST='development--harmonious-marzipan-a98a6b.netlify.app';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOB_ID=/^ltr_[a-zA-Z0-9]{8,64}$/;
const EVENTS=new Set(['mailed','in_transit','in_local_area','processed_for_delivery','delivered','failed','re-routed','returned_to_sender','international_exit','pickup_available','issue']);
const env=name=>globalThis.Netlify?.env?.get(name)||process.env[name];
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const safeHeaders={'Content-Type':'application/json'};
const fixedAddress={address_line1:'210 King Street',address_city:'San Francisco',address_state:'CA',address_zip:'94107',address_country:'US'};
function esc(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function samplePayload(type,recipient){
 const text=phase1Letter(type,recipient);
 if(!text)return null;
 const p=new URLSearchParams({description:'CreditPilot AI fictional SAMPLE ONLY',use_type:'operational',mail_type:'usps_first_class',color:'false',double_sided:'false',
 file:'<html><head><meta charset="utf-8"><style>@page{size:letter;margin:0}body{font-family:Arial,sans-serif;margin:1.1in .75in;font-size:12px;line-height:1.45}.sample{white-space:pre-wrap}</style></head><body><div class="sample">'+esc(text)+'</div></body></html>'});
 for(const [kind,name] of [['to','Example Recipient — Sandbox'],['from','CreditPilot AI Demo']]){
  for(const [key,value] of Object.entries({name,...fixedAddress}))p.set(kind+'['+key+']',value);
 }
 return p;
}
function sanitizeLob(data,expectedId){
 if(!data||!LOB_ID.test(data.id||'')||(expectedId&&data.id!==expectedId)||data.object!=='letter')throw Error('Unexpected sandbox response');
 const events=Array.isArray(data.tracking_events)?data.tracking_events.slice(0,10000):[];
 let latest=null;
 for(const e of events){
  const time=typeof e?.time==='string'?Date.parse(e.time):NaN;
  if(!Number.isFinite(time)||time<0||time> Date.now()+86400000)continue;
  const raw=String(e.type||'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
  const key=raw==='re_routed'?'re-routed':raw;
  if(!latest||time>latest.time)latest={time,type:EVENTS.has(key)?key:'other'};
 }
 const state=data.deleted===true||['deleted','canceled','cancelled'].includes(data.status)?'deleted':data.status==='failed'?'failed':'created';
 return {p_lob_id:data.id,p_state:state,p_tracking_count:events.length,p_latest_event:latest?.type||null,p_latest_event_at:latest?new Date(latest.time).toISOString():null};
}
async function reqJson(url,options,timeout=8000){
 const res=await fetch(url,{...options,signal:AbortSignal.timeout(timeout),redirect:'error'});
 return {status:res.status,ok:res.ok,data:await res.json().catch(()=>null)};
}
export default async (request,context)=>{
 if(request.method!=='POST')return reply(405,{error:'Method not allowed.'});
 if(new URL(request.url).hostname!==DEV_HOST||(context?.deploy?.context&&context.deploy.context!=='branch-deploy'))return reply(403,{error:'Open the CreditPilot AI development branch.'});
 const token=(request.headers.get('authorization')||'').match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token||token.length>4096)return reply(401,{error:'Sign in again.'});
 let body;
 try{const raw=await request.text();if(raw.length>1024)throw Error();body=JSON.parse(raw);}catch{return reply(400,{error:'Invalid sandbox request.'});}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['action','letterId'].includes(k))||!['submit','sync','check'].includes(body.action)||(body.action==='check'?body.letterId!==undefined:(typeof body.letterId!=='string'||!UUID.test(body.letterId))))return reply(400,{error:'Only a linked fictional letter ID is accepted.'});
 const key=env('LOB_TEST_API_KEY'),supabaseUrl=env('SUPABASE_URL'),anon=env('SUPABASE_ANON_KEY'),secret=env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY');
 if(typeof key!=='string'||!/^test_[A-Za-z0-9_-]+$/.test(key))return reply(503,{error:'Configure the Lob TEST API key in the development function environment.'});
 if(!supabaseUrl||!anon||!secret||secret===anon||(!secret.startsWith('sb_secret_')&&!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(secret)))return reply(503,{error:'Configure a server-only Supabase secret key for sandbox status storage.'});
 let base;
 try{const parsed=new URL(supabaseUrl);if(parsed.protocol!=='https:'||parsed.hostname!=='lbcnaofmoyazdgbdgqoh.supabase.co'||parsed.username||parsed.password||parsed.port)throw Error();base=parsed.origin;}catch{return reply(503,{error:'Preview database configuration is unavailable.'});}
 const serviceHeaders={...safeHeaders,apikey:secret,...(secret.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+secret})};
 const userHeaders={...safeHeaders,apikey:anon,Authorization:'Bearer '+token};
 const lobHeaders={Authorization:'Basic '+Buffer.from(key+':').toString('base64')};
 const rpc=(args)=>reqJson(base+'/rest/v1/rpc/creditpilot_preview_lob_mailings_server',{method:'POST',headers:serviceHeaders,body:JSON.stringify(args)});
 try{
  const user=await reqJson(base+'/auth/v1/user',{headers:userHeaders});
  if(!user.ok||!user.data?.email_confirmed_at||!UUID.test(user.data?.id||''))return reply(401,{error:'Verified login required.'});
  const owner=await reqJson(base+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers:userHeaders,body:'{}'});
  if(!owner.ok||owner.data!==true)return reply(403,{error:'Verified owner access required.'});
  if(body.action==='check'){
   const check=await rpc({p_action:'check',p_actor_id:user.data.id,p_letter_id:null});
   if(!check.ok||check.data?.ready!==true)return reply(check.data?.code==='42501'?403:503,{error:check.data?.code==='42501'?'Current owner preview acknowledgement required.':'Sandbox storage authorization is unavailable. Configure the server-only Supabase secret key.'});
   const probe=await reqJson('https://api.lob.com/v1/letters?limit=1',{headers:lobHeaders},12000);
   if(!probe.ok||!Array.isArray(probe.data?.data))return reply(502,{error:'Lob did not accept the test connection. Verify the test API key.'});
   return reply(200,{mode:'test',message:'Lob test connection and status storage verified. No test letter created.'});
  }
  const common={p_actor_id:user.data.id,p_letter_id:body.letterId};
  const claim=await rpc({...common,p_action:body.action==='submit'?'reserve_submit':'reserve_sync'});
  if(!claim.ok){
   const code=claim.data?.code,message=claim.data?.message;
   if(message==='Sandbox retry window expired; reconcile before resubmission')return reply(409,{error:'Retry window expired. Check the Lob test dashboard before creating a new record; no duplicate was sent.'});
   if(code==='42501')return reply(403,{error:'Current owner and customer preview agreements are required.'});
   if(code==='22023')return reply(409,{error:'This sample is not ready for that sandbox action. Refresh the queue.'});
   return reply(503,{error:'Sandbox storage authorization is unavailable. Verify the server-only Supabase key.'});
  }
  if(claim.data?.already_created)return reply(200,{mode:'test',message:'Sample already linked; no new request sent.'});
  if(claim.data?.cooldown)return reply(200,{mode:'test',message:'Recently checked. Wait for the next refresh.'});
  const c=claim.data;
  if(!UUID.test(c?.attempt_id||'')||!UUID.test(c?.operation_id||''))return reply(502,{error:'Sandbox reservation incomplete; refresh the queue.'});
  let result;
  if(body.action==='submit'){
   const p=samplePayload(c.letter_type,c.recipient);
   if(!p||c.lob_id)return reply(409,{error:'Invalid sample template; no letter was submitted.'});
   result=await reqJson('https://api.lob.com/v1/letters',{method:'POST',headers:{...lobHeaders,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':c.attempt_id},body:p},12000);
  }else{
   if(!LOB_ID.test(c.lob_id||''))return reply(409,{error:'No linked sandbox record.'});
   result=await reqJson('https://api.lob.com/v1/letters/'+encodeURIComponent(c.lob_id),{headers:lobHeaders},12000);
  }
  if(!result.ok)return reply(502,{error:body.action==='submit'?'Lob did not confirm the sample. Retry only through this same sample after 30 seconds.':'Lob could not verify the sandbox record. Previous status is retained.'});
  const safe=sanitizeLob(result.data,body.action==='sync'?c.lob_id:null);
  const saved=await rpc({...common,p_action:'record',p_operation_id:c.operation_id,...safe});
  if(!saved.ok||saved.data?.recorded!==true)return reply(502,{error:'Lob responded but storage was not confirmed. Refresh or retry this same sample; do not create a replacement.'});
  return reply(200,{mode:'test',message:body.action==='submit'?'Fictional sample linked to Lob test mode. No physical mail sent.':'Lob test record checked. No physical delivery implied.'});
 }catch{return reply(502,{error:'Sandbox request could not be confirmed. Refresh or retry the same sample after 30 seconds; no live mail is enabled.'});}
};
export {samplePayload,sanitizeLob};
