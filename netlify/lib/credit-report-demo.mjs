// Fictional internal testing schema, NOT the IdentityIQ API format.
// Live provider adapters must be implemented from approved documentation.
export const BUREAUS = Object.freeze(['Experian','Equifax','TransUnion']);
const sampleJSON = "{\"format\":\"creditpilot-demo-v1\",\"fictional\":true,\"statement_date\":\"2026-11-01\",\"payment_period\":\"2026-09\",\"reports\":[{\"bureau\":\"Experian\",\"tradelines\":[{\"reference\":\"DEMO-1042\",\"creditor\":\"Example Bank\",\"account_type\":\"Credit card\",\"current_balance_cents\":245000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-2077\",\"creditor\":\"Sample Card Co.\",\"account_type\":\"Credit card\",\"current_balance_cents\":36000,\"account_state\":\"Open\",\"payment_marker\":\"30 days late\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-4055\",\"creditor\":\"Example Finance\",\"account_type\":\"Installment loan\",\"current_balance_cents\":0,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-6088\",\"creditor\":\"Sample Retail\",\"account_type\":\"Credit card\",\"current_balance_cents\":42000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-7100\",\"creditor\":\"Demo Auto\",\"account_type\":\"Auto loan\",\"current_balance_cents\":740000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"}]},{\"bureau\":\"Equifax\",\"tradelines\":[{\"reference\":\"DEMO-7100\",\"creditor\":\"Demo Auto\",\"account_type\":\"Auto loan\",\"current_balance_cents\":740000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-6088\",\"creditor\":\"Sample Retail\",\"account_type\":\"Credit card\",\"current_balance_cents\":42000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-4055\",\"creditor\":\"Example Finance\",\"account_type\":\"Installment loan\",\"current_balance_cents\":0,\"account_state\":\"Closed\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-2077\",\"creditor\":\"Sample Card Co.\",\"account_type\":\"Credit card\",\"current_balance_cents\":36000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-1042\",\"creditor\":\"Example Bank\",\"account_type\":\"Credit card\",\"current_balance_cents\":125000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"}]},{\"bureau\":\"TransUnion\",\"tradelines\":[{\"reference\":\"DEMO-1042\",\"creditor\":\"Example Bank\",\"account_type\":\"Credit card\",\"current_balance_cents\":125000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-4055\",\"creditor\":\"Example Finance\",\"account_type\":\"Installment loan\",\"current_balance_cents\":0,\"account_state\":\"Closed\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-2077\",\"creditor\":\"Sample Card Co.\",\"account_type\":\"Credit card\",\"current_balance_cents\":36000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"},{\"reference\":\"DEMO-6088\",\"creditor\":\"Sample Retail\",\"account_type\":\"Credit card\",\"current_balance_cents\":42000,\"account_state\":\"Open\",\"payment_marker\":\"Current\",\"reported_on\":\"2026-11-01\"}]}]}";
const evidence = Object.freeze({
  "DEMO-1042": "Fictional October 28 statement shows $1,250; subsequent activity is unknown.",
  "DEMO-2077": "Fictional September payment receipt shows submission before the due date; posting and contractual terms require review.",
  "DEMO-4055": "Fictional August account closure confirmation; effective reporting date needs verification.",
  "DEMO-6088": "No contradictory evidence supplied.",
  "DEMO-7100": "No TransUnion record in this invented sample; furnisher coverage is unknown."
});
export function getDemoReportJSON(){return sampleJSON;}
const fail = () => {throw new Error('Invalid fictional report format');};
const shape=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const dateOK = d => typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const textOK = v => typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=100;
export function normalizeDemoReport(json){
 if(typeof json!=='string'||json.length>64000)fail();
 let raw;try{raw=JSON.parse(json);}catch{fail();}
 if(!shape(raw,['format','fictional','statement_date','payment_period','reports'])||raw.fictional!==true||raw.format!=='creditpilot-demo-v1'||!dateOK(raw.statement_date)||raw.payment_period!=='2026-09'||!Array.isArray(raw.reports)||raw.reports.length!==3)fail();
 const seen=new Set(),byId=new Map(),bureauCounts={};
 for(const report of raw.reports){
   if(!shape(report,['bureau','tradelines'])||!BUREAUS.includes(report.bureau)||seen.has(report.bureau)||!Array.isArray(report.tradelines)||report.tradelines.length>100)fail();
   seen.add(report.bureau);bureauCounts[report.bureau]=report.tradelines.length;
   for(const row of report.tradelines){
     if(!shape(row,['reference','creditor','account_type','current_balance_cents','account_state','payment_marker','reported_on'])||!Object.hasOwn(evidence,row.reference)||!textOK(row.creditor)||!['Credit card','Installment loan','Auto loan'].includes(row.account_type)||!Number.isSafeInteger(row.current_balance_cents)||row.current_balance_cents<0||row.current_balance_cents>100000000||row.current_balance_cents%100!==0||!['Open','Closed'].includes(row.account_state)||!['Current','30 days late','60 days late','90 days late'].includes(row.payment_marker)||!dateOK(row.reported_on)||row.reported_on>raw.statement_date)fail();
     let account=byId.get(row.reference);
     if(!account){
       account={id:row.reference,name:row.creditor,type:row.account_type,reports:Object.fromEntries(BUREAUS.map(b=>[b,null])),evidence:evidence[row.reference]};byId.set(row.reference,account);
     }
     if(account.name!==row.creditor||account.type!==row.account_type||account.reports[report.bureau]!==null)fail();
     account.reports[report.bureau]={balance:row.current_balance_cents/100,status:row.account_state,payment:row.payment_marker,asOf:row.reported_on};
   }
 }
 if(!byId.size)fail();
 const accounts=[...byId.values()].sort((a,b)=>a.id.localeCompare(b.id));
 return {accounts,statementDate:raw.statement_date,paymentPeriod:raw.payment_period,bureauCounts,recordCount:Object.values(bureauCounts).reduce((a,b)=>a+b,0),accountCount:accounts.length,limitedCoverage:accounts.filter(a=>BUREAUS.some(b=>a.reports[b]===null)).length};
}
export function getDemoPortfolio(){return normalizeDemoReport(getDemoReportJSON());}
