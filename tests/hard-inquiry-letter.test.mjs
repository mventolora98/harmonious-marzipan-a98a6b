import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('const journeyVersion='),html.indexOf('\nif (supabase) {',html.indexOf('const journeyVersion=')));
const ids=['DEMO-1042','DEMO-2077','DEMO-4055'];
const report='11111111-1111-4111-8111-111111111111',account='22222222-2222-4222-8222-222222222222';
class Node{
 constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.textContent='';this.classList={contains:()=>false};this.style={};this.disabled=false;this.checked=false;this.events={}}
 append(...nodes){this.children.push(...nodes)} prepend(...nodes){this.children.unshift(...nodes)} replaceChildren(...nodes){this.children=nodes} addEventListener(e,fn){this.events[e]=fn} emit(e){this.events[e]?.()} querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
 find(id){return this.id===id?this:this.children.map(c=>c.find(id)).find(Boolean)}
}
function harness(production=false){
 const nodes={},el=k=>nodes[k]??=new Node();
 const sample={version:'journey-preview-v1',enrollment:'window_elapsed',report_status:'published',report_id:report,cases:ids.map(finding=>({finding,status:'not_opened',initiator:null})),correspondence:[...['innovis','lexis','sage','chex','nctue','factor','clarity'].map(recipient=>({type:'freeze',recipient,status:'not_recorded'})),...['correction','dispute'].flatMap(type=>['equifax','experian','transunion'].map(recipient=>({type,recipient,status:'not_recorded'})))]};
 let reads=0,writes=0;
 const ctx=vm.createContext({el,developmentAI:!production,document:{querySelector:()=>el('overview'),createElement:t=>new Node(t)},Option:function(t,v){return Object.assign(new Node('option'),{textContent:t,value:v})},supabase:{rpc:async(n,a)=>{assert.equal(n,'creditpilot_preview_journey');reads++;const data=structuredClone(sample);if(!a.p_customer_id)data.report_id=null;else{assert.equal(a.p_customer_id,account);if(data.report_status==='not_attached')data.report_id=null;}return {data,error:null}}},disputeTrackRpc:async()=>{writes++;throw Error('Unexpected action')},loadDisputeTrackOwner:async()=>{},loadOwnerOperations:async()=>{},reportOwnerBusy:false,mailOwnerBusy:false,disputeTrackFindings:Object.fromEntries(ids.map(id=>[id,{name:id,issue:'sample'}])),phase1Targets:Object.fromEntries(['freeze','correction','dispute'].map(t=>[t,Object.fromEntries(sample.correspondence.filter(m=>m.type===t).map(m=>[m.recipient,m.recipient]))]))});
 vm.runInContext(source,ctx);
 const run=x=>vm.runInContext(x,ctx);
 ctx.accounts=[{email_verified:true,user_id:account,is_owner:false}];run('initJourneyOwner(accounts)');el('journeyOwnerCustomer').value=account;
 const root=el('journeyOwnerContent'),find=id=>root.find(id);
 const draft=(id,reviewed)=>{ctx.id=id;ctx.reviewed=reviewed;return run('journeyInquiryDraft(id,reviewed)')};
 const select=id=>{const n=find('journeyInquiryScenario');n.value=id;n.emit('change')};
 const review=()=>{const n=find('journeyInquiryReviewed');n.checked=true;n.emit('change')};
 const click=()=>find('journeyInquiryGenerate').emit('click');
 const output=()=>find('journeyInquiryOutput')?.children[0]?.textContent;
 return {sample,run,el,root,find,draft,select,review,click,output,reads:()=>reads,writes:()=>writes,load:()=>run('journeyLoad(true)')};
}
test('three concrete evidence scenarios produce individual bureau-specific, conditional investigation requests',()=>{
 const h=harness();for(const [key,bureau,reason] of [['purpose','Experian','permissible purpose'],['duplicate','Equifax','duplicate reporting'],['classification','TransUnion','classification']]){
  const draft=h.draft(key,true);assert.match(draft,/FICTIONAL TRAINING DRAFT — NOT FOR MAILING/);assert.match(draft,new RegExp('Recipient: '+bureau));assert.match(draft,/Inquiry date: October/);assert.match(draft,new RegExp(reason));assert.match(draft,/Please investigate/);assert.match(draft,/No real consumer identity/);assert(!draft.includes(account));assert(!draft.includes(report));
 }
});
test('unknown, accurate, tampered and unreviewed inputs cannot generate a letter',()=>{const h=harness();for(const id of ['unknown','accurate','__proto__','constructor','',null,'other'])assert.equal(h.draft(id,true),null);for(const check of [false,undefined,null,'true',1])assert.equal(h.draft('purpose',check),null)});
test('review required, selecting another scenario clears previous evidence and output; no writes',async()=>{
 const h=harness();await h.load();assert(h.find('journeyInquiryPreview'));h.select('purpose');h.click();assert.equal(h.output(),undefined);h.review();h.click();assert.match(h.output(),/Experian/);h.select('duplicate');assert.equal(h.output(),undefined);assert.equal(h.find('journeyInquiryReviewed').checked,false);h.click();assert.equal(h.output(),undefined);h.review();h.click();assert.match(h.output(),/Equifax/);assert.equal(h.reads(),1);assert.equal(h.writes(),0);
});
test('accurate and unrecognized scenario disables evidence review, even manipulated checkbox cannot create letter',async()=>{
 const h=harness();await h.load();for(const id of ['accurate','unknown']){h.select(id);assert(h.find('journeyInquiryReviewed').disabled);h.review();h.click();assert.equal(h.output(),undefined);}
});
test('clear and unchecking review remove any earlier draft',async()=>{
 const h=harness();await h.load();h.select('classification');h.review();h.click();assert(h.output());const n=h.find('journeyInquiryReviewed');n.checked=false;n.emit('change');assert.equal(h.output(),undefined);h.review();h.click();assert(h.output());h.find('journeyInquiryClear').emit('click');assert.equal(h.output(),undefined);assert.equal(h.find('journeyInquiryScenario').value,'');
});
test('refresh or account reset removes preview output; stale control cannot generate',async()=>{
 const h=harness();await h.load();h.select('purpose');h.review();h.click();const old=h.find('journeyInquiryGenerate'),out=h.find('journeyInquiryOutput');assert(h.output());await h.load();assert.equal(h.output(),undefined);old.emit('click');assert.equal(out.children.length,0);h.run('journeyReset()');assert.equal(h.find('journeyInquiryPreview'),undefined);
});
test('unpublished reports, customer dashboard and production cannot display inquiry preview',async()=>{
 const h=harness();h.sample.report_status='analyzed';await h.load();assert.equal(h.find('journeyInquiryPreview'),undefined);h.sample.report_status='published';await h.run('journeyLoad(false)');assert.equal(h.el('journeyCustomerContent').find('journeyInquiryPreview'),undefined);
 const p=harness(true);await p.load();assert.equal(p.reads(),0);assert.equal(p.find('journeyInquiryPreview'),undefined);
});
