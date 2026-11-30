export default async (req)=>{
const reply=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const host="development--harmonious-marzipan-a98a6b.netlify.app";
if(req.method!=="POST")return reply({error:"Method not allowed"},405);
if(new URL(req.url).hostname!==host||req.headers.get("origin")!=="https://"+host)return reply({error:"Invalid origin"},403);
const secret=Netlify.env.get("TURNSTILE_SECRET_KEY"),url=Netlify.env.get("SUPABASE_URL"),key=Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
if(!secret||!url||!key)return reply({error:"Signup not configured"},503);
try{
const raw=await req.text();if(raw.length>10000)return reply({error:"Request too large"},413);
const {firstName,lastName,email,phone,marketingConsent,turnstileToken}=JSON.parse(raw);
const nameOk=x=>typeof x==="string"&&x.trim().length>=1&&x.length<=80;
if(!nameOk(firstName)||!nameOk(lastName)||typeof email!=="string"||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof phone!=="string"||phone.length>40||typeof marketingConsent!=="boolean"||typeof turnstileToken!=="string"||!turnstileToken||turnstileToken.length>2048)return reply({error:"Check form and verification"},400);
const v=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:new URLSearchParams({secret,response:turnstileToken}),signal:AbortSignal.timeout(8000)});
const check=await v.json();if(!check.success||check.hostname!==host||check.action!=="flight_signup")return reply({error:"Verification failed"},403);
const headers={apikey:key,"content-type":"application/json",Prefer:"return=minimal"};if(!key.startsWith("sb_secret_"))headers.authorization="Bearer "+key;
const saved=await fetch(url.replace(/\/$/,"")+"/rest/v1/creditpilot_marketing_leads",{method:"POST",headers,body:JSON.stringify({first_name:firstName.trim(),last_name:lastName.trim(),email:email.trim().toLowerCase(),phone:phone.trim()||null,marketing_consent:marketingConsent}),signal:AbortSignal.timeout(8000)});
if(!saved.ok){console.error("Lead storage failed",saved.status);return reply({error:"Unable to save signup"},503)}
return reply({ok:true});
}catch{return reply({error:"Unable to process signup"},503)}
};
export const config={path:"/api/flight-signup",method:["POST"],rateLimit:{action:"rate_limit",aggregateBy:"ip",windowSize:60,windowLimit:5}};
