import { getDemoPortfolio, BUREAUS } from './credit-report-demo.mjs';
// These standalone examples are a different fictional report from the AI portfolio.
export const standaloneCases = Object.freeze([
 {id:'ex1',bureau:'Experian',creditor:'Example Bank',account:'XXXX-1042',issue:'Balance discrepancy',reported:'$2,450 balance on sample report dated November 1, 2026',evidence:'Fictional statement dated October 28, 2026 shows $1,250; intervening activity and reporting cutoff require verification',request:'Verify the balance as of the reporting date and correct it if inaccurate or incomplete.',metro:'Potential balance / reporting-date consistency question; no Metro 2 field-level determination.'},
 {id:'ex2',bureau:'Experian',creditor:'Sample Card Co.',account:'XXXX-2077',issue:'Potential incorrect late payment',reported:'30 days late for September 2026',evidence:'Fictional payment receipt shows payment submitted before the contractual due date; posting and grace-period terms require review',request:'Investigate payment dates and contractual terms, then correct the payment history if inaccurate.',metro:'Potential payment-history / payment-rating consistency question; no violation established.'},
 {id:'tu1',bureau:'TransUnion',creditor:'Demo Collections',account:'XXXX-3091',issue:'Potential duplicate tradeline',reported:'Two entries that appear to describe the same collection obligation',evidence:'Fictional entries show matching original creditor and amount; whether these represent distinct permissible reporting requires investigation',request:'Determine whether the entries are accurate and complete; correct or remove any duplicate or unverifiable information as appropriate.',metro:'Potential account-identity and status consistency question; not proof of improper Metro 2 reporting.'},
 {id:'eq1',bureau:'Equifax',creditor:'Example Finance',account:'XXXX-4055',issue:'Account status discrepancy',reported:'Account shown as open on a fictional November 2026 report',evidence:'Fictional closure confirmation dated August 2026; investigate reporting effective date',request:'Verify the status and relevant dates and correct any inaccurate status.',metro:'Potential account-status and date consistency question; no field-level validation.'},
 {id:'eq2',bureau:'Equifax',creditor:'Sample Auto',account:'XXXX-5088',issue:'Payment history discrepancy',reported:'A late-payment marker for July 2026',evidence:'Fictional payment ledger shows a timely payment; payment application and reporting period need verification',request:'Review the payment ledger and correct any inaccurate payment-history marker.',metro:'Potential payment-history-profile consistency question; no violation established.'}
]);
const definitions = [
 {id:'analysis-balance-1042',accountId:'DEMO-1042',field:'balance',issue:'Balance discrepancy',request:'Verify the balance on the reporting date and correct it if inaccurate or incomplete.',metro:'Potential balance / reporting-date consistency question; no Metro 2 field-level determination.'},
 {id:'analysis-payment-2077',accountId:'DEMO-2077',field:'payment',issue:'Payment history discrepancy',request:'Verify contractual due date, payment submission and posting dates, and correct the payment marker if inaccurate.',metro:'Potential payment-history consistency question; no violation established.'},
 {id:'analysis-status-4055',accountId:'DEMO-4055',field:'status',issue:'Account status discrepancy',request:'Verify the effective closure and reporting dates and correct the account status if inaccurate.',metro:'Potential account-status consistency question; no field-level validation.'}
];
const money=v=>v.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
export function getAnalysisCases(){
 const {accounts}=getDemoPortfolio();
 return definitions.flatMap(def=>{
  const a=accounts.find(x=>x.id===def.accountId);
  if(!a||BUREAUS.some(b=>!a.reports[b]))return [];
  const rows=BUREAUS.map(b=>({bureau:b,...a.reports[b]}));
  if(new Set(rows.map(r=>r.asOf)).size!==1)return [];
  // The odd-one-out is only a candidate to verify, never proof that it is wrong.
  const outliers=rows.filter(r=>rows.filter(x=>x[def.field]===r[def.field]).length===1);
  if(outliers.length!==1)return [];
  const r=outliers[0],others=rows.filter(x=>x.bureau!==r.bureau);
  if(others[0][def.field]!==others[1][def.field])return [];
  const value=def.field==='balance'?money(r.balance):r[def.field];
  const alternate=def.field==='balance'?money(others[0].balance):others[0][def.field];
  const context=def.field==='payment'?'September 2026 payment marker':'report dated '+r.asOf;
  return [{id:def.id,accountId:a.id,bureau:r.bureau,creditor:a.name,account:'XXXX-'+a.id.slice(-4),issue:def.issue,reported:value+' on '+context+'; '+others.map(x=>x.bureau).join(' and ')+' show '+alternate,evidence:a.evidence,request:def.request,metro:def.metro}];
 });
}
export function getCasesFor(source){return source==='analysis'?getAnalysisCases():source==='examples'?standaloneCases:[];}
export function toReviewCard(x){return {id:x.id,accountId:x.accountId||null,bureau:x.bureau,creditor:x.creditor,account:x.account,issue:x.issue,reported:x.reported,evidence:x.evidence,request:x.request};}
export function parseDemoSelection(raw){
 if(typeof raw!=='string'||raw.length>2048)return null;
 let body;try{body=JSON.parse(raw);}catch{return null;}
 if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).length!==3||!['analysis','examples'].includes(body.source)||body.reviewed!==true||!Array.isArray(body.ids)||!body.ids.length||body.ids.length>5||new Set(body.ids).size!==body.ids.length||body.ids.some(x=>typeof x!=='string'))return null;
 const cases=getCasesFor(body.source);
 if(body.ids.some(id=>!cases.some(x=>x.id===id)))return null;
 const selected=cases.filter(x=>body.ids.includes(x.id));
 const groups=new Map();
 for(const x of selected){if(!groups.has(x.bureau))groups.set(x.bureau,[]);groups.get(x.bureau).push(x);}
 return {source:body.source,selected,groups};
}
