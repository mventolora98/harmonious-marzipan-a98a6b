import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf('const journeyResultFixtures='),end=html.indexOf('const journeyRoundLabels=',start);
const code=html.slice(start,end);
const ids=['DEMO-1042','DEMO-2077','DEMO-4055'];
function setup(){
 const ctx=vm.createContext({});vm.runInContext(code,ctx);
 const run=x=>JSON.parse(JSON.stringify(vm.runInContext(x,ctx)));
 const snapshot=(id,outcome)=>run('journeyResultSnapshot('+JSON.stringify(id)+','+JSON.stringify(outcome)+')');
 const compare=(id,s)=>{ctx.id=id;ctx.s=s;return run('journeyCompareResult(id,s.before,s.after,s.response)');};
 const stored=(id,status,outcome)=>{ctx.id=id;ctx.status=status;ctx.outcome=outcome;return run('journeyStoredResult(id,status,outcome)')};
 const draft=(r,reviewed)=>{ctx.r=r;ctx.reviewed=reviewed;return run('journeyFollowupDraft(r,reviewed)')};
 return {ctx,run,snapshot,compare,stored,draft};
}
test('all six fictional comparisons explicitly distinguish corrected, deletion, unchanged, missing, unconfirmed and changed',()=>{
 const h=setup(),r=h.run('journeyResultsTestBench()');
 assert.deepEqual(r.map(x=>x.state),['corrected','deleted','unchanged','waiting','ambiguous','changed']);
 assert(r.every(x=>x.repeatAllowed===false));assert.equal(r[1].followup,'Entry explicitly removed');assert.equal(r[4].followup,null);
});
test('all three fields compare the same historical period and observed updated value',()=>{
 const h=setup();for(const id of ids){
  for(const [sample,state] of [['sample_matches','corrected'],['sample_unchanged','unchanged'],['sample_unavailable','waiting']]){
   const r=h.compare(id,h.snapshot(id,sample));assert.equal(r.state,state);assert.equal(r.repeatAllowed,false);
  }
 }
});
test('missing or incomplete report never means deletion even if response says removed',()=>{
 const h=setup(),id=ids[0];for(const mutate of [s=>s.after=null,s=>s.after.complete=false,s=>s.response=null,s=>s.response.confirmed=false,s=>s.response.disposition='reviewed',s=>s.after.value='unexpected']){
  const s=h.snapshot(id,'sample_deleted');mutate(s);assert(['waiting','ambiguous'].includes(h.compare(id,s).state));
 }
});
test('wrong bureau, member, field, time period, date or report identity fails closed',()=>{
 const h=setup(),id=ids[1];for(const mutate of [s=>s.after.bureau='Equifax',s=>s.after.subject='other',s=>s.after.period='October 2026',s=>s.response.finding=ids[2],s=>s.after.field='Different field',s=>s.after.date='2026-11-01',s=>s.response.date='2026-12-11',s=>s.after.date='2026-02-30',s=>s.before.sample=false,s=>s.response.sample=false,s=>s.before.value='bad']){
  const s=h.snapshot(id,'sample_matches');mutate(s);assert.equal(h.compare(id,s).state,'ambiguous');
 }
});
test('only valid saved outcomes accepted; pending is never corrected or repeat eligible',()=>{
 const h=setup();for(const id of ids){
  assert.equal(h.stored(id,'requested',null).state,'pending');assert.equal(h.stored(id,'reviewed',null).state,'pending');assert.equal(h.stored(id,'reviewed','sample_matches'),null);
  assert.equal(h.stored(id,'closed','sample_matches').state,'corrected');assert.equal(h.stored(id,'closed','sample_unchanged').state,'unchanged');assert.equal(h.stored(id,'closed','sample_unavailable').state,'waiting');assert.equal(h.stored(id,'closed','sample_deleted'),null);assert.equal(h.stored(id,'closed',null),null);
 }
});
test('follow-up draft requires an unchanged comparison and explicit additional sample evidence review',()=>{
 const h=setup();for(const id of ids){
  const r=h.stored(id,'closed','sample_unchanged');
  assert.equal(h.draft(r,false),null);assert.equal(h.draft(r,1),null);
  const draft=h.draft(r,true);assert.match(draft,/FICTIONAL FOLLOW-UP TRAINING DRAFT — NOT FOR MAILING/);assert.match(draft,/December 10/);assert.match(draft,/New sample evidence reviewed/);assert.match(draft,/not approved, stored, submitted, or mailed/);
  for(const state of ['corrected','deleted','ambiguous','waiting','changed','pending'])assert.equal(h.draft({...r,state},true),null);
  assert.equal(h.draft({...r,followup:'fake value'},true),null);
 }
});
test('customer summary counts observed correction only once; duplicates and invalid outcomes route to review',()=>{
 const h=setup();const row=(id,status,outcome,report_id='sample-report')=>({finding_id:id,status,outcome,report_id});
 h.ctx.rows=[row(ids[0],'closed','sample_matches'),row(ids[1],'closed','sample_unchanged'),row(ids[2],'closed','sample_unavailable')];assert.deepEqual(h.run('journeyResultSummary(rows)'),{corrected:1,review:1,waiting:1});
 h.ctx.rows.push(row(ids[0],'closed','sample_matches'));assert.deepEqual(h.run('journeyResultSummary(rows)'),{corrected:0,review:2,waiting:1});
 h.ctx.rows=[row(ids[0],'closed','sample_deleted'),row(ids[1],'reviewed',null),row(ids[2],'closed',null)];assert.deepEqual(h.run('journeyResultSummary(rows)'),{corrected:0,review:2,waiting:1});
});
test('engine is pure and wired to existing authenticated tracker, owner-only test runner and notification path',()=>{
 assert.doesNotMatch(code,/supabase|fetch\(|localStorage|setInterval|sendMail/);
 assert.match(html,/const result=journeyStoredResult\(c.finding_id,c.status,c.outcome\)/);
 assert.match(html,/if\(!owner&&rows.length\)\{\s*const counts=journeyResultSummary\(rows\)/);
 assert.match(html,/if\(!disputeTrackVisible\(true\)\)return;\s*for\(const x of journeyResultsTestBench\(\)\)/);
 assert.match(html,/!journeyVisible\(true\)\|\|journeyBusy.owner\|\|journeySeq.owner!==seq/);
 assert.match(html,/case_followup:\{title:'Simulated follow-up ready'/);
 assert.match(html,/Existing saved outcome format does not support recording deletions yet\./i);
});
test('customer results automatically display saved outcome summaries with no follow-up action controls',()=>{
 const block=html.slice(html.indexOf('const disputeTrackFindings='),html.indexOf('async function loadDisputeTrackCustomer('));
 class Node{
  constructor(tag,value,cls){this.tag=tag;this.textContent=value??'';this.className=cls;this.children=[];this.dataset={};this.style={};}
  append(...a){this.children.push(...a)} replaceChildren(...a){this.children=a}
  querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
 }
 const root=new Node('div'),node=(t,v,c)=>new Node(t,v,c);
 const rows=ids.map((finding_id,i)=>({report_id:'fictional-report',finding_id,status:'closed',initiator:'owner',outcome:['sample_matches','sample_unchanged','sample_unavailable'][i],customer_email:'private@example.invalid'}));
 const ctx=vm.createContext({root,rows,reportNode:node,reportDate:()=> 'Sample date',journeyMetric:(label,value)=>node('strong',label+' '+value)});
 vm.runInContext(code+'\n'+block,ctx);vm.runInContext('renderDisputeTrackList(root,rows,false)',ctx);
 const flatten=n=>[n.textContent,...n.children.map(flatten)].join(' ');
 const body=flatten(root);
 for(const expected of [/Sample corrections observed 1/,/Needs team review 1/,/Waiting for results 1/,/Sample correction observed/,/Sample difference remains/,/Awaiting comparable result/])assert.match(body,expected);
 assert(!body.includes('private@example.invalid'));assert.equal(root.querySelectorAll('button').length,0);assert.equal(root.querySelectorAll('input').length,0);
});
test('owner next-round UI requires evidence checkbox, clears output on deselection and rejects stale account',()=>{
 const block=html.slice(html.indexOf('const journeyVersion='),html.indexOf('\nif (supabase) {',html.indexOf('const journeyVersion=')));
 class Node{
  constructor(tag='div'){this.tag=tag;this.children=[];this.textContent='';this.value='';this.checked=false;this.disabled=false;this.style={};this.events={};this.classList={contains:()=>false};}
  append(...a){this.children.push(...a)} prepend(...a){this.children.unshift(...a)} replaceChildren(...a){this.children=a} addEventListener(k,fn){this.events[k]=fn} querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
 }
 const nodes={},el=k=>nodes[k]??=new Node();
 const ctx=vm.createContext({el,developmentAI:true,document:{createElement:t=>new Node(t),querySelector:()=>new Node()},disputeTrackFindings:Object.fromEntries(ids.map(id=>[id,{name:id}])),supabase:{rpc:()=>{throw Error('No network allowed')}}});
 const run=x=>vm.runInContext(x,ctx);run(block);
 el('journeyOwnerCustomer').value='sample-account';run("journeyRecords.owner={};journeyShowRound([{id:'DEMO-2077',field:'September payment history',baseline:'30 days late',comparison:'Current',followup:'30 days late',next:'evidence',evidence:'Posting records',result:journeyStoredResult('DEMO-2077','closed','sample_unchanged')}]);journeyControls(true)");
 const root=el('journeyOwnerContent'),check=root.querySelectorAll('input')[0],button=root.querySelectorAll('button')[0];
 assert.equal(button.disabled,true);button.events.click();assert.equal(root.querySelectorAll('pre').length,0);
 check.checked=true;check.events.change();assert.equal(button.disabled,false);button.events.click();assert.match(root.querySelectorAll('pre')[0].textContent,/FICTIONAL FOLLOW-UP TRAINING DRAFT/);
 check.checked=false;check.events.change();assert.equal(root.querySelectorAll('pre').length,0);
 check.checked=true;check.events.change();el('journeyOwnerCustomer').value='other-account';button.events.click();assert.equal(root.querySelectorAll('pre').length,0);
});
