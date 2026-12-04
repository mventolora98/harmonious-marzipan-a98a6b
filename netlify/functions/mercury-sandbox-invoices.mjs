const HOST='development--harmonious-marzipan-a98a6b.netlify.app';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export default async function(req){
 if(new URL(req.url).hostname!==HOST)return reply({error:'Not found'},404);
 if(req.method!=='GET')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY');
 if(!base||!key)return reply({error:'Authentication configuration missing'},503);
 try{
 const headers={apikey:key,Authorization:auth};
 const user=await fetch(base+'/auth/v1/user',{headers,signal:AbortSignal.timeout(8000)});
 if(!user.ok||!(await user.json()).email_confirmed_at)return reply({error:'Verified login required'},401);
 const owner=await fetch(base+'/rest/v1/rpc/creditpilot_is_owner',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000)});
 if(!owner.ok||await owner.json()!==true)return reply({error:'Owner access required'},403);
 const token=Netlify.env.get('MERCURY_SANDBOX_API_TOKEN');
 if(!token)return reply({error:'Sandbox token missing'},503);
 const upstream=await fetch('https://api-sandbox.mercury.com/api/v1/ar/invoices?limit=50&order=desc',{headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!upstream.ok)return reply({error:'Mercury sandbox request failed',upstreamStatus:upstream.status},502);
 const data=await upstream.json();
 if(!Array.isArray(data.invoices))return reply({error:'Unexpected sandbox response'},502);
 return reply({mode:'sandbox',invoices:data.invoices.map(({invoiceNumber,amount,currencyCode,status,dueDate})=>({invoiceNumber,amount,currencyCode,status,dueDate})),hasMore:!!data.page?.nextPage});
 }catch{return reply({error:'Connection unavailable'},502);}
}
export const config={path:'/api/mercury-sandbox-invoices',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:15}};
