const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const sample={fictional:true,account:'Example Bank / DEMO-1042',reports:[{bureau:'Experian',asOf:'2026-11-01',balance:2450},{bureau:'Equifax',asOf:'2026-11-01',balance:1250}],evidence:{type:'fictional statement',date:'2026-10-28',balance:1250}};
const bureauNames=["Experian","Equifax","TransUnion"];
const portfolio=[
  {
    "id": "DEMO-1042",
    "name": "Example Bank",
    "type": "Credit card",
    "reports": {
      "Experian": {
        "balance": 2450,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "Equifax": {
        "balance": 1250,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "TransUnion": {
        "balance": 1250,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      }
    },
    "evidence": "Fictional October 28 statement shows $1,250; subsequent activity is unknown."
  },
  {
    "id": "DEMO-2077",
    "name": "Sample Card Co.",
    "type": "Credit card",
    "reports": {
      "Experian": {
        "balance": 360,
        "status": "Open",
        "payment": "30 days late",
        "asOf": "2026-11-01"
      },
      "Equifax": {
        "balance": 360,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "TransUnion": {
        "balance": 360,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      }
    },
    "evidence": "Fictional September payment receipt shows submission before the due date; posting and contractual terms require review."
  },
  {
    "id": "DEMO-4055",
    "name": "Example Finance",
    "type": "Installment loan",
    "reports": {
      "Experian": {
        "balance": 0,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "Equifax": {
        "balance": 0,
        "status": "Closed",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "TransUnion": {
        "balance": 0,
        "status": "Closed",
        "payment": "Current",
        "asOf": "2026-11-01"
      }
    },
    "evidence": "Fictional August account closure confirmation; effective reporting date needs verification."
  },
  {
    "id": "DEMO-6088",
    "name": "Sample Retail",
    "type": "Credit card",
    "reports": {
      "Experian": {
        "balance": 420,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "Equifax": {
        "balance": 420,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "TransUnion": {
        "balance": 420,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      }
    },
    "evidence": "No contradictory evidence supplied."
  },
  {
    "id": "DEMO-7100",
    "name": "Demo Auto",
    "type": "Auto loan",
    "reports": {
      "Experian": {
        "balance": 7400,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "Equifax": {
        "balance": 7400,
        "status": "Open",
        "payment": "Current",
        "asOf": "2026-11-01"
      },
      "TransUnion": null
    },
    "evidence": "No TransUnion record in this invented sample; furnisher coverage is unknown."
  }
];
const fields=[['balance','Balance'],['status','Account status'],['payment','September 2026 payment marker']];
function comparePortfolio(accounts){
 return accounts.map(account=>{
  const entries=bureauNames.filter(b=>account.reports[b]).map(b=>({bureau:b,...account.reports[b]}));
  const missing=bureauNames.filter(b=>!account.reports[b]);
  const differences=[];
  const dates=new Set(entries.map(x=>x.asOf));
  if(dates.size>1)differences.push({field:'Reporting dates',values:entries.map(x=>({bureau:x.bureau,value:x.asOf})),note:'Different reporting dates prevent a direct like-for-like comparison.'});
  else if(entries.length>1)for(const [key,label] of fields){
   const values=entries.map(x=>({bureau:x.bureau,value:key==='balance'?'$'+x[key].toLocaleString('en-US'):String(x[key])}));
   if(new Set(entries.map(x=>x[key])).size>1)differences.push({field:label,values,note:key==='balance'?'Same-date balance spread: $'+(Math.max(...entries.map(x=>x.balance))-Math.min(...entries.map(x=>x.balance))).toLocaleString('en-US'):''});
  }
  return {id:account.id,name:account.name,type:account.type,coverage:entries.length,missing,differences,classification:differences.length?'review':missing.length?'limited_coverage':'consistent'};
 });
}
const validText=x=>typeof x==='string'&&x.trim().length>0&&x.length<=1400;
const validList=x=>Array.isArray(x)&&x.length>0&&x.length<=6&&x.every(validText);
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
 const view=new URL(req.url).searchParams.get('view');
 if(view!==null&&view!=='dashboard'&&view!=='portfolio')return reply({error:'Invalid analysis view'},400);
 const dashboard=view==='dashboard';
 const multi=view==='portfolio';
 const format={type:'json_schema',name:'creditpilot_demo_analysis',strict:true,schema:{type:'object',additionalProperties:false,properties:{summary:{type:'string'},possible_explanations:{type:'array',items:{type:'string'}},evidence_to_review:{type:'array',items:{type:'string'}},next_step:{type:'string'}},required:['summary','possible_explanations','evidence_to_review','next_step']}};
 const comparison=multi?comparePortfolio(portfolio):[];
 const review=comparison.filter(a=>a.classification==='review');
 const portfolioFormat={type:'json_schema',name:'creditpilot_portfolio_analysis',strict:true,schema:{type:'object',additionalProperties:false,properties:{accounts:{type:'array',items:{type:'object',additionalProperties:false,properties:{id:{type:'string',enum:review.map(a=>a.id)},possible_explanations:{type:'array',items:{type:'string'}},evidence_to_review:{type:'array',items:{type:'string'}},next_step:{type:'string'}},required:['id','possible_explanations','evidence_to_review','next_step']}}},required:['accounts']}};
 const r=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+ai,'Content-Type':'application/json'},body:JSON.stringify({model:Netlify.env.get('OPENAI_MODEL')||'gpt-4.1-mini',store:false,max_output_tokens:multi?2200:800,instructions:multi?'Review the provided fictional accounts only. Deterministic comparisons identify accounts requiring verification, not established errors. Return exactly one entry per supplied review account, keeping the ID unchanged. Explain plausible non-error or error explanations as possibilities, evidence needed to verify that exact account and reporting date, and a neutral next step. In September payment-marker cases distinguish submission from posting, due date and contractual terms. Do not invent facts, give legal advice, promise removals, draft letters, or recommend disputing accurate information.':dashboard?'Review only the supplied invented credit report. Clearly distinguish observations from possible explanations. Identify the $1,200 difference and what evidence is needed to verify the correct balance on the reporting date. Suggest a neutral next step based on verified facts. Do not invent evidence, imply a reporting violation, promise deletions, recommend disputing accurate information, produce a dispute letter, or give legal advice. Keep each section concise and use the required schema.':'Analyze only the supplied fictional credit report. Identify potential inconsistencies, alternative explanations, evidence needed, and a short draft request for verification. Do not assert violations, invent facts, promise deletion, or recommend disputing accurate information. Label the draft fictional and not for mailing. Return concise plain text.',input:JSON.stringify(multi?{fictional:true,review_accounts:review.map(a=>({account:portfolio.find(p=>p.id===a.id),comparison:a}))}:sample),...(multi?{text:{format:portfolioFormat}}:dashboard?{text:{format}}:{})}),signal:AbortSignal.timeout(multi?30000:18000)});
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
 if(multi){
 let result;try{result=JSON.parse(analysis);}catch{return reply({error:'AI response incomplete'},502);}
 if(!Array.isArray(result?.accounts)||result.accounts.length!==review.length)return reply({error:'AI response incomplete'},502);
 const byId=new Map();
 for(const a of result.accounts){
  if(!a||!review.some(x=>x.id===a.id)||byId.has(a.id)||!validList(a.possible_explanations)||!validList(a.evidence_to_review)||!validText(a.next_step))return reply({error:'AI response incomplete'},502);
  byId.set(a.id,{possible_explanations:a.possible_explanations,evidence_to_review:a.evidence_to_review,next_step:a.next_step});
 }
 const accounts=comparison.map(a=>({...a,...(byId.has(a.id)?{ai:byId.get(a.id)}:{ai:null})}));
 return reply({demo:true,view:'portfolio',accounts,summary:{total:accounts.length,review:accounts.filter(a=>a.classification==='review').length,consistent:accounts.filter(a=>a.classification==='consistent').length,limitedCoverage:accounts.filter(a=>a.classification==='limited_coverage').length}});
 }
 if(dashboard){
 let findings;try{findings=JSON.parse(analysis);}catch{return reply({error:'AI response incomplete'},502);}
 const validText=x=>typeof x==='string'&&x.trim().length>0&&x.length<=3000;
 const validList=x=>Array.isArray(x)&&x.length>0&&x.length<=10&&x.every(validText);
 if(!findings||!validText(findings.summary)||!validList(findings.possible_explanations)||!validList(findings.evidence_to_review)||!validText(findings.next_step))return reply({error:'AI response incomplete'},502);
 return reply({demo:true,view:'dashboard',findings:{summary:findings.summary,possible_explanations:findings.possible_explanations,evidence_to_review:findings.evidence_to_review,next_step:findings.next_step}});
 }
 return reply({demo:true,analysis});
 }catch{return reply({error:'Demo analysis unavailable'},503);}
}
export const config={path:'/api/ai-credit-analysis',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:3}};
