const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const sample={fictional:true,account:'Example Bank / DEMO-1042',reports:[{bureau:'Experian',asOf:'2026-11-01',balance:2450},{bureau:'Equifax',asOf:'2026-11-01',balance:1250}],evidence:{type:'fictional statement',date:'2026-10-28',balance:1250}};
export default async function(req){
 if(new URL(req.url).hostname!=='development--harmonious-marzipan-a98a6b.netlify.app')return reply({error:'Not found'},404);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY'),ai=Netlify.env.get('OPENAI_API_KEY');
 if(!base||!key||!ai)return reply({error:'Configuration unavailable'},503);
 try{
 const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
 const u=await fetch(base+'/auth/v1/user',{headers,signal:AbortSignal.timeout(5000)});
 if(!u.ok)return reply({error:'Verified login required'},401);
 const user=await u.json();
 if(!user.email_confirmed_at)return reply({error:'Verified login required'},401);
 const b=await fetch(base+'/rest/v1/rpc/creditpilot_service_access_get',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(5000)});
 if(!b.ok)return reply({error:'Access verification unavailable'},503);
 if((await b.json())?.[0]?.allowed!==true)return reply({error:'Service preview access unavailable'},403);
 const r=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+ai,'Content-Type':'application/json'},body:JSON.stringify({model:Netlify.env.get('OPENAI_MODEL')||'gpt-4.1-mini',store:false,max_output_tokens:800,instructions:'Analyze only the supplied fictional credit report. Identify potential inconsistencies, alternative explanations, evidence needed, and a short draft request for verification. Do not assert violations, invent facts, promise deletion, or recommend disputing accurate information. Label the draft fictional and not for mailing. Return concise plain text.',input:JSON.stringify(sample)}),signal:AbortSignal.timeout(18000)});
 if(!r.ok){
 const detail=await r.json().catch(()=>null);
 const allowedCodes=new Set(['credit_balance_exhausted','insufficient_quota','rate_limit_exceeded','slow_down','organization_spend_limit_exceeded','project_spend_limit_exceeded','api_key_spend_limit_exceeded','organization_usage_limit_exceeded','model_not_found','invalid_api_key','server_is_overloaded']);
 const rawCode=detail?.error?.code;
 const rawType=detail?.error?.type;
 const providerCode=allowedCodes.has(rawCode)?rawCode:allowedCodes.has(rawType)?rawType:'unknown';
 return reply({error:'AI provider unavailable',providerStatus:r.status,providerCode},502);
 }
 const data=await r.json();
 const analysis=data.output?.flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n');
 if(data.status!=='completed'||!analysis)return reply({error:'AI response incomplete'},502);
 return reply({demo:true,analysis});
 }catch{return reply({error:'Demo analysis unavailable'},503);}
}
export const config={path:'/api/ai-credit-analysis',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:3}};
