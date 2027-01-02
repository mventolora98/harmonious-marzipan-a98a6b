const host='development--harmonious-marzipan-a98a6b.netlify.app';
const portal='https://'+host+'/';
const messages=Object.freeze({
 letter_submitted:['Customer review request received','A test customer submitted a fictional letter for review. Sign in to the Owner Console and open Letter Review Queue.'],
 letter_reviewed:['Your letter review is complete','The CreditPilot AI team reviewed your fictional letter selection. Sign in to your Mailing Center to see the current status.'],
 changes_requested:['Your letter review needs attention','The CreditPilot AI team requested changes to your fictional letter selection. Sign in to your Mailing Center and contact the review team.'],
 draft_ready:['Your letter preview is ready','A fictional draft is ready for your review. Sign in to your Mailing Center to review and acknowledge the preview.'],
 customer_authorized:['Customer preview acknowledgement received','A test customer completed the fictional preview acknowledgement. Sign in to the Owner Console to verify and review the sample.'],
 letter_approved:['Your letter preview was approved','The CreditPilot AI team approved your fictional sample. Sign in to your Mailing Center to see the status.'],
 mail_test_recorded:['Mailing test recorded','A sandbox mailing test was recorded. No physical letter was sent. Sign in to your Mailing Center to see the status.']
});
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function handle(req,env,fetcher=fetch){
 if(new URL(req.url).hostname!==host)return reply({error:'Not found'},404);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=env.get('SUPABASE_URL'),anon=env.get('SUPABASE_ANON_KEY'),service=env.get('SUPABASE_SECRET_KEY')||env.get('SUPABASE_SERVICE_ROLE_KEY'),key=env.get('CREDITPILOT_RESEND_API_KEY');
 if(!base||!anon||!service)return reply({error:'Unavailable'},503);
 try{
  const userResponse=await fetcher(base+'/auth/v1/user',{headers:{apikey:anon,Authorization:auth},signal:AbortSignal.timeout(5000)});
  if(!userResponse.ok)return reply({error:'Verified login required'},401);
  const user=await userResponse.json();
  if(!user?.id||!user.email_confirmed_at)return reply({error:'Verified login required'},401);
  if(!key)return reply({mode:'preview',configured:false});
  const rpc=async(name,body)=>{
   const res=await fetcher(base+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service,...(service.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+service}),'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
   if(!res.ok)throw Error('Queue unavailable');
   return res.json();
  };
  const rows=await rpc('creditpilot_preview_email_claim',{p_actor:user.id});
  if(!Array.isArray(rows)||rows.length>5)throw Error('Invalid queue');
  const results=await Promise.allSettled(rows.map(async row=>{
   let provider=null,retry=true;
   if(!Object.hasOwn(messages,row.kind)||typeof row.email!=='string'||!row.id||!row.lease){retry=false;}
   else{
    const [subject,body]=messages[row.kind];
    try{
     const response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'creditpilot-preview/'+row.id},body:JSON.stringify({from:'CreditPilot AI <notifications@mycreditpilotai.com>',to:[row.email],subject:'[TEST] '+subject,text:body+'\n\n'+portal+'\n\nCreditPilot AI LLC — development rehearsal only. No real disputes or physical mailing.'}),signal:AbortSignal.timeout(7000)});
     if(response.ok){const result=await response.json();if(typeof result.id==='string'&&result.id)provider=result.id;}
     else retry=response.status===429||response.status>=500;
    }catch{}
   }
   await rpc('creditpilot_preview_email_finish',{p_id:row.id,p_lease:row.lease,p_provider_id:provider,p_retry:retry});
   return !!provider;
  }));
  return reply({mode:'preview',configured:true,accepted:results.filter(r=>r.status==='fulfilled'&&r.value).length,unconfirmed:results.filter(r=>r.status!=='fulfilled'||!r.value).length});
 }catch{return reply({error:'Notification queue unavailable'},503);}
}
export default req=>handle(req,Netlify.env);
