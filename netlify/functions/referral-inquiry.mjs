export default async (req,ctx)=>{
const reply=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
if(req.method!=="POST")return reply({error:"Method not allowed"},405);
if(req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Invalid origin"},403);
const secret=Netlify.env.get("TURNSTILE_SECRET_KEY"),url=Netlify.env.get("SUPABASE_URL"),key=Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
if(!secret||!url||!key)return reply({error:"Referral intake not configured"},503);
try{
const raw=await req.text();if(raw.length>12000)return reply({error:"Request too large"},413);
const {name,email,message,referralCode,consent,turnstileToken}=JSON.parse(raw);
if(consent!==true||typeof name!=="string"||name.trim().length<2||name.length>100||typeof email!=="string"||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof message!=="string"||message.length>500||typeof referralCode!=="string"||! /^[a-z0-9_-]{1,40}$/.test(referralCode)||typeof turnstileToken!=="string"||!turnstileToken)return reply({error:"Check form and verification"},400);
const v=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:new URLSearchParams({secret,response:turnstileToken})});
const check=await v.json();if(!check.success||check.hostname!==new URL(req.url).hostname)return reply({error:"Verification failed"},403);
const headers={"apikey":key,"content-type":"application/json"};if(!key.startsWith("sb_secret_"))headers.authorization="Bearer "+key;
const saved=await fetch(url.replace(/\/$/,"")+"/rest/v1/rpc/creditpilot_submit_referral",{method:"POST",headers,body:JSON.stringify({p_referral_code:referralCode,p_contact_name:name,p_contact_email:email,p_message:message,p_consent:true})});
if(!saved.ok){console.error("Referral storage failed",saved.status);return reply({error:"Unable to save inquiry"},503)}
const api=Netlify.env.get("RESEND_API_KEY"),to=Netlify.env.get("REFERRAL_NOTIFY_TO"),from=Netlify.env.get("REFERRAL_NOTIFY_FROM");
if(api&&to&&from){try{const sent=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+api,"content-type":"application/json"},body:JSON.stringify({from,to:to.split(",").map(x=>x.trim()),subject:"CreditPilot AI: New referral",text:"New inquiry from "+referralCode+". Sign in to Owner Console to review."})});if(!sent.ok)console.error("Notification failed",sent.status)}catch{console.error("Notification failed")}}
return reply({ok:true});
}catch{return reply({error:"Unable to process inquiry"},503)}
};
export const config={path:"/api/referral-inquiry",method:["POST"],rateLimit:{action:"rate_limit",aggregateBy:"ip",windowSize:60,windowLimit:5}};
