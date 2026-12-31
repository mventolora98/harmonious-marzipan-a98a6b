import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf('const journeyVersion='),html.indexOf('\nif (supabase) {',html.indexOf('const journeyVersion=')));
const ids=['DEMO-1042','DEMO-2077','DEMO-4055'];
const uid='22222222-2222-4222-8222-222222222222';
class Node{
 constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.textContent='';this.classes=new Set();this.classList={contains:x=>this.classes.has(x),add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};this.style={};this.disabled=false;}
 append(...nodes){this.children.push(...nodes)} prepend(...nodes){this.children.unshift(...nodes)} replaceChildren(...nodes){this.children=nodes} addEventListener(){} querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
}
function harness({production=false,report='published',signed=true}={}){
 const nodes={},el=k=>nodes[k]??=new Node();
 const data={version:'journey-preview-v1',enrollment:'window_elapsed',report_status:report,report_id:null,cases:ids.map(finding=>({finding,status:'not_opened',initiator:null})),correspondence:[...['innovis','lexis','sage','chex','nctue','factor','clarity'].map(recipient=>({type:'freeze',recipient,status:'not_recorded'})),...['correction','dispute'].flatMap(type=>['equifax','experian','transunion'].map(recipient=>({type,recipient,status:'not_recorded'})))]};
 const calls=[];let before=async()=>{},error=null;
 const ctx=vm.createContext({el,developmentAI:!production,mailCustomerUser:signed?uid:null,supportSessionUser:signed?uid:null,document:{querySelector:()=>el('mailing'),createElement:t=>new Node(t)},supabase:{rpc:async(n,a)=>{calls.push({n,args:JSON.parse(JSON.stringify(a))});assert.equal(n,'creditpilot_preview_journey');assert.deepEqual(Object.keys(a),[]);await before();return {data:structuredClone(data),error}}}});
 vm.runInContext(src,ctx);
 const run=x=>vm.runInContext(x,ctx);
 const cards=()=>el('customerInquiryCards').children;
 const allText=n=>[n.textContent,...n.children.map(allText)].join(' ');
 return {data,calls,run,el,ctx,load:()=>run('refreshCustomerInquirySamples()'),cards,body:()=>cards().map(allText).join(' '),status:()=>el('customerInquiryStatus').textContent,fail:()=>error=Error('no access'),before:fn=>before=fn};
}
test('automatically renders same three standalone inquiry sample letters after verified published report; no write or generation controls',async()=>{
 const h=harness();await h.load();assert.deepEqual(h.calls,[{n:'creditpilot_preview_journey',args:{}}]);assert.equal(h.cards().length,3);for(const bureau of ['Experian','Equifax','TransUnion'])assert.match(h.body(),new RegExp(bureau));
 assert.match(h.body(),/FICTIONAL TRAINING DRAFT — NOT FOR MAILING/);assert.match(h.body(),/Not approved or mailed/);assert.match(h.body(),/Mailing: not started. Bureau response: none/);assert.match(h.status(),/No customer action/);assert(!h.body().includes(uid));assert.equal(h.el('customerInquiryCards').querySelectorAll('button').length,0);assert.equal(h.el('customerInquiryCards').querySelectorAll('input').length,0);assert.equal(h.el('customerInquiryCards').querySelectorAll('pre').length,3);
});
test('unreleased or missing report shows waiting, no letters',async()=>{for(const report of ['not_attached','imported','analyzed']){const h=harness({report});await h.load();assert.equal(h.cards().length,0);assert.match(h.status(),/Waiting for a released fictional report/);}});
test('unverified/unauthenticated, owner view, inactive mailing center and production do not load',async()=>{
 for(const h of [harness({signed:false}),harness({production:true}),harness(),harness(),harness()]){
  if(h.ctx.mailCustomerUser&&h.ctx.developmentAI){h.el('dashboardView').classes.add('hidden');}
  await h.load();assert.equal(h.calls.length,0);assert.equal(h.cards().length,0);
 }
 const h=harness();h.el('mailing').classes.add('hidden');await h.load();assert.equal(h.calls.length,0);
 const j=harness();j.el('customerMailPreview').classes.add('hidden');await j.load();assert.equal(j.calls.length,0);
 const k=harness();k.ctx.supportSessionUser='other';await k.load();assert.equal(k.calls.length,0);
});
test('denied access, malformed shape or leaked owner report ID fail closed and erase earlier letters',async()=>{
 for(const mutate of [h=>h.fail(),h=>h.data.cases.pop(),h=>h.data.report_id=uid,h=>h.data.correspondence[0].status='draft']){
  const h=harness();await h.load();assert.equal(h.cards().length,3);mutate(h);await h.load();assert.equal(h.cards().length,0);assert.match(h.status(),/Unable to verify/);
 }
});
test('signout, account switch, or navigation while lookup pending cannot render stale output',async()=>{
 for(const change of [h=>{h.ctx.mailCustomerUser=null;h.run('resetCustomerInquirySamples()')},h=>{h.ctx.mailCustomerUser='another';h.ctx.supportSessionUser='another';h.run('resetCustomerInquirySamples()')},h=>{h.el('mailing').classes.add('hidden');h.run('resetCustomerInquirySamples()')}]){
  const h=harness();h.before(()=>change(h));await h.load();assert.equal(h.cards().length,0);
 }
});
test('refresh uses current server status, clears old output, ignores unsupported sample scenarios',async()=>{
 const h=harness();await h.load();assert.equal(h.cards().length,3);assert(!h.body().includes('Unrecognized company — insufficient evidence'));assert(!h.body().includes('Accurate inquiry — no dispute'));
 h.data.report_status='analyzed';await h.load();assert.equal(h.cards().length,0);h.data.report_status='published';await h.load();assert.equal(h.cards().length,3);assert.equal(h.calls.length,3);
});
test('customer entry point, loading and teardown are wired into original navigation and mailing refresh',()=>{
 const section=html.slice(html.indexOf('id="customerInquiryDisputeLink"'),html.indexOf('Advanced FCRA Dispute Letter Builder'));
 assert.match(section,/data-go="mailing"/);
 assert.match(html,/id="customerInquiryLetters"/);assert.match(html,/void refreshCustomerInquirySamples\(\);/);assert.match(html,/if\(name!=='mailing'\)resetCustomerInquirySamples\(\);/);
 assert.match(html,/customerInquiryDisputeLink'\)\.classList\.add\('hidden'\);resetCustomerInquirySamples/);
 assert.match(html,/!owner&&\(!row\.approved_at\|\|row\.status==='draft'\)/);
 assert.match(html,/View previously approved fictional sample letter/);
});
test('normal correspondence exposes exact sample only for previously approved letters, never draft or owner controls',()=>{
 const start=html.indexOf('function renderMailCards('),end=html.indexOf('function mailOwnerActive(',start);
 const nodes={},el=k=>nodes[k]??=new Node();const c=vm.createContext({
  el,mailStateLabel:{draft:'Draft',approved:'Approved',cancelled:'Cancelled'},mailTypeLabel:{dispute:'First-round sample'},phase1Targets:{dispute:{experian:'Experian'}},mailNode:(t,v)=>Object.assign(new Node(t),{textContent:v??''}),mailDisplayStatus:r=>r.status,mailTime:()=>'-',phase1Letter:(t,r)=>'Exact fictional '+t+' '+r,mailOwnerControls:()=>{throw Error('owner controls called')},
 });
 // The row count getter is used solely for the empty state.
 Object.defineProperty(Node.prototype,'childElementCount',{get(){return this.children.length},configurable:true});
 vm.runInContext(html.slice(start,end),c);
 c.rows=[{id:'draft',template_version:'sample-v1',status:'draft',letter_type:'dispute',recipient:'experian',approved_at:null},{id:'approved',template_version:'sample-v1',status:'approved',letter_type:'dispute',recipient:'experian',approved_at:'2026-12-30T12:00:00Z'},{id:'cancelled-unapproved',template_version:'sample-v1',status:'cancelled',letter_type:'dispute',recipient:'experian',approved_at:null}];
 vm.runInContext('renderMailCards(rows,false)',c);
 const root=el('mailCustomerRows');
 assert.equal(root.children.length,1);assert.equal(root.querySelectorAll('pre')[0].textContent,'Exact fictional dispute experian');assert.equal(root.querySelectorAll('button').length,0);
});
