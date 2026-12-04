const fictionalDisputes=[
 {id:'ex1',bureau:'Experian',creditor:'Example Bank',account:'XXXX-1042',issue:'Balance discrepancy',reported:'$2,450 balance on sample report dated November 1, 2026',evidence:'Fictional statement dated October 28, 2026 shows $1,250; intervening activity and reporting cutoff require verification',request:'Verify the balance as of the reporting date and correct it if inaccurate or incomplete.',metro:'Potential balance / reporting-date consistency question; no Metro 2 field-level determination.'},
 {id:'ex2',bureau:'Experian',creditor:'Sample Card Co.',account:'XXXX-2077',issue:'Potential incorrect late payment',reported:'30 days late for September 2026',evidence:'Fictional payment receipt shows payment submitted before the contractual due date; posting and grace-period terms require review',request:'Investigate payment dates and contractual terms, then correct the payment history if inaccurate.',metro:'Potential payment-history / payment-rating consistency question; no violation established.'},
 {id:'tu1',bureau:'TransUnion',creditor:'Demo Collections',account:'XXXX-3091',issue:'Potential duplicate tradeline',reported:'Two entries that appear to describe the same collection obligation',evidence:'Fictional entries show matching original creditor and amount; whether these represent distinct permissible reporting requires investigation',request:'Determine whether the entries are accurate and complete; correct or remove any duplicate or unverifiable information as appropriate.',metro:'Potential account-identity and status consistency question; not proof of improper Metro 2 reporting.'},
 {id:'eq1',bureau:'Equifax',creditor:'Example Finance',account:'XXXX-4055',issue:'Account status discrepancy',reported:'Account shown as open on a fictional November 2026 report',evidence:'Fictional closure confirmation dated August 2026; investigate reporting effective date',request:'Verify the status and relevant dates and correct any inaccurate status.',metro:'Potential account-status and date consistency question; no field-level validation.'},
 {id:'eq2',bureau:'Equifax',creditor:'Sample Auto',account:'XXXX-5088',issue:'Payment history discrepancy',reported:'A late-payment marker for July 2026',evidence:'Fictional payment ledger shows a timely payment; payment application and reporting period need verification',request:'Review the payment ledger and correct any inaccurate payment-history marker.',metro:'Potential payment-history-profile consistency question; no violation established.'}
];
function composeDemoLetter(bureau,items){
 const lines=[
 'DEMONSTRATION ONLY — FICTIONAL DATA — NOT FOR MAILING','',
 'Demo Customer','123 Fictional Lane','Example City, NC 00000','',
 'Date: November 14, 2026','To: '+bureau+' — Consumer Dispute Department','',
 'Subject: Request for Reinvestigation of Multiple Disputed Credit Report Entries',
 '',
 'Dear '+bureau+' Dispute Department:',
 '',
 'I am writing to dispute the accuracy or completeness of the specific items identified below in my fictional consumer report. Under 15 U.S.C. § 1681i(a), I request a reasonable reinvestigation of each identified item and consideration of the supporting information described. Please forward relevant dispute information to the appropriate furnisher(s), as applicable.',
 '',
 'DISPUTED ITEMS ('+items.length+')',''
 ];
 items.forEach((x,i)=>lines.push(
 (i+1)+'. '+x.creditor+' — '+x.account,
 'Disputed issue: '+x.issue,
 'Information appearing on report: '+x.reported+'.',
 'Basis and available evidence: '+x.evidence+'.',
 'Requested action: '+x.request,
 'Reporting consistency observation: '+x.metro,
 ''
 ));
 lines.push(
 'REQUESTED INVESTIGATION AND RESULTS','',
 'Please investigate each item separately, consider the described supporting evidence, and correct or delete information where required by the results of the investigation and applicable law. If an item is verified as accurate and complete, please explain the investigation outcome as required by law. Please provide the written results and any revised consumer report to which I am entitled under 15 U.S.C. § 1681i.',
 '',
 'The reporting consistency observations above are questions for review, not established violations of the Metro 2 reporting standard or the FCRA. No proprietary Metro 2 specification or underlying reporting file has been examined in this demonstration.',
 '',
 'Attachments (fictional; not actually attached): sample report excerpts and account-specific supporting documents.',
 '',
 'Sincerely,','Demo Customer','',
 'DEMO ONLY — NOT FOR SUBMISSION OR MAILING'
 );
 return lines.join('\n');
}

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export default async function(req){
 if(new URL(req.url).hostname!=='development--harmonious-marzipan-a98a6b.netlify.app')return reply({error:'Not found'},404);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY');
 if(!base||!key)return reply({error:'Configuration unavailable'},503);
 try{
 const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
 const u=await fetch(base+'/auth/v1/user',{headers,signal:AbortSignal.timeout(8000)});
 if(!u.ok)return reply({error:'Verified login required'},401);
 const user=await u.json();
 if(!user.email_confirmed_at)return reply({error:'Verified login required'},401);
 const b=await fetch(base+'/rest/v1/rpc/creditpilot_billing_preview_get',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(8000)});
 if(!b.ok)return reply({error:'Access verification unavailable'},503);
 if((await b.json())?.[0]?.status!=='preview')return reply({error:'Activate free preview first'},403);
 const raw=await req.text();if(raw.length>2048)return reply({error:'Invalid selection'},400);
 const {ids}=JSON.parse(raw);
 if(!Array.isArray(ids)||!ids.length||ids.length>5||ids.some(id=>!fictionalDisputes.some(x=>x.id===id)))return reply({error:'Invalid selection'},400);
 const groups=new Map();
 for(const x of fictionalDisputes.filter(x=>ids.includes(x.id))){if(!groups.has(x.bureau))groups.set(x.bureau,[]);groups.get(x.bureau).push(x);}
 const reference=String(user.id).slice(0,8);
 return reply({letters:Array.from(groups,([bureau,items])=>({bureau,count:items.length,letter:'CREDITPILOT AI — PROTECTED PREVIEW — REF '+reference+'\n\n'+composeDemoLetter(bureau,items)})),reference});
 }catch{return reply({error:'Preview unavailable'},503);}
}
export const config={path:'/api/protected-letter-preview',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:12}};
