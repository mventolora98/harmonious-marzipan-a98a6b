import { getDemoPortfolio, BUREAUS } from '../lib/credit-report-demo.mjs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export default async function(req){
 if(new URL(req.url).hostname!=='development--harmonious-marzipan-a98a6b.netlify.app')return reply({error:'Not found'},404);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 // No caller-supplied report data or credentials are accepted.
 if(req.body!==null)return reply({error:'Sample only; request bodies are not accepted'},400);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY');
 if(!base||!key)return reply({error:'Configuration unavailable'},503);
 try{
  const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
  const u=await fetch(base+'/auth/v1/user',{headers,signal:AbortSignal.timeout(5000)});
  if(!u.ok||!(await u.json()).email_confirmed_at)return reply({error:'Verified login required'},401);
  const b=await fetch(base+'/rest/v1/rpc/creditpilot_service_access_get',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(5000)});
  if(!b.ok)return reply({error:'Access verification unavailable'},503);
  if((await b.json())?.[0]?.allowed!==true)return reply({error:'Service preview access unavailable'},403);
  const {accounts,...summary}=getDemoPortfolio();
  return reply({demo:true,source:'CreditPilot fictional JSON',format:'creditpilot-demo-v1',bureaus:BUREAUS,summary,accounts:accounts.map(({evidence,...account})=>account)});
 }catch{return reply({error:'Sample import unavailable'},503);}
}
export const config={path:'/api/credit-report-import',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:6}};
