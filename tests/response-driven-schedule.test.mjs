import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf('const journeyVersion='),html.indexOf('\nif (supabase) {',html.indexOf('const journeyVersion=')));
const dates=html.slice(html.indexOf('const roadmapDayMs='),html.indexOf('\n',html.indexOf('const roadmapDateLabel=')))+'\n'+html.slice(html.indexOf('function roadmapCalendarDate('),html.indexOf('function resetRoadmap('));
const ids=['DEMO-1042','DEMO-2077','DEMO-4055'],account='22222222-2222-4222-8222-222222222222';
class Node{
 constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.textContent='';this.disabled=false;this.style={};this.classList={contains:()=>false};}
 append(...a){this.children.push(...a)} replaceChildren(...a){this.children=a} addEventListener(){} querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
}
function setup(){
 const nodes={},el=k=>nodes[k]??=new Node();
 const data={version:'journey-preview-v1',enrollment:'window_elapsed',report_status:'published',report_id:null,cases:ids.map(finding=>({finding,status:'not_opened',initiator:null})),correspondence:[...['innovis','lexis','sage','chex','nctue','factor','clarity'].map(recipient=>({type:'freeze',recipient,status:'not_recorded'})),...['correction','dispute'].flatMap(type=>['equifax','experian','transunion'].map(recipient=>({type,recipient,status:'not_recorded'})))]};
 const context=vm.createContext({el,data,account,developmentAI:true,document:{createElement:t=>new Node(t)},Option:function(t,v){return Object.assign(new Node('option'),{textContent:t,value:v})},disputeTrackFindings:Object.fromEntries(ids.map(id=>[id,{name:id}])),supabase:{rpc(){throw Error('No network calls permitted in scheduler')}}});
 const run=s=>vm.runInContext(s,context);run(dates+'\n'+src);
 const plan=(day,owner=false)=>{context.calendar=day===null?null:{day};return JSON.parse(JSON.stringify(run('journeySchedulePlan(data,'+owner+',calendar)')))};
 const allText=n=>[n.textContent,...n.children.map(allText)].join(' ');
 return {context,run,data,plan,el,allText};
}
test('registration day 1 through 15, first round 16 through 30, then only response-driven review',()=>{
 const h=setup();
 for(const [day,phase] of [[1,'identifiers'],[15,'identifiers'],[16,'round_one'],[30,'round_one'],[31,'response_driven'],[90,'response_driven']]){
  const p=h.plan(day);assert.equal(p.phase,phase);assert.equal(p.repeatAllowed,false);
 }
 assert.match(h.plan(15).focus,/Keep accurate information/);
 assert.match(h.plan(16).focus,/supported discrepancies/);
 assert.match(h.plan(31).focus,/actual submission/);
});
test('calendar respects Eastern dates across midnight and never dates a future registration',()=>{
 const h=setup();
 assert.equal(h.run("roadmapWindow('2026-12-01T04:00:00Z', new Date('2026-12-01T04:59:59Z')).day"),1);
 assert.equal(h.run("roadmapWindow('2026-12-01T04:00:00Z', new Date('2026-12-01T05:00:00Z')).day"),2);
 assert.equal(h.run("roadmapWindow('2026-12-01T05:00:10Z', new Date('2026-12-01T05:00:00Z'))"),null);
 for(const d of [null,0,-1,1.5,'16'])assert.equal(h.plan(d).phase,'unknown');
});
test('missing walkthrough or released report stops planning automatic advancement',()=>{
 const h=setup();h.data.enrollment='started';assert.match(h.plan(18).focus,/prerequisites pending/);h.data.enrollment='window_elapsed';h.data.report_status='analyzed';assert.match(h.plan(45).focus,/prerequisites pending/);assert.equal(h.plan(45).repeatAllowed,false);
});
test('delivery status and passage of time never imply a bureau result',()=>{
 const h=setup();for(const m of h.data.correspondence.filter(x=>x.type==='dispute'))m.status='delivered';
 const p=h.plan(60);assert.equal(p.recorded,0);assert.equal(p.repeatAllowed,false);assert.match(p.followup,/wait for results after confirmed submission/);
 assert.deepEqual(p.cases.map(c=>c.status),['not_opened','not_opened','not_opened']);
});
test('recorded fictional outcomes never imply an actual correction or new dispute',()=>{
 const h=setup();h.data.cases.forEach(c=>Object.assign(c,{status:'closed',initiator:'owner'}));
 for(const day of [20,31,90]){const p=h.plan(day);assert.equal(p.remaining,0);assert.equal(p.recorded,3);assert.equal(p.repeatAllowed,false);assert.match(p.focus,/no additional round is scheduled automatically/);assert.match(p.followup,/Simulated follow-up/);}
});
test('invalid records, unauthorized owner report IDs or draft correspondence fail closed',()=>{
 for(const mutate of [h=>h.data.cases.pop(),h=>h.data.report_id=account,h=>h.data.cases[0].status='new_round',h=>h.data.correspondence[0].status='draft']){
  const h=setup();mutate(h);assert.equal(h.plan(31),null);
 }
});
test('customer and selected owner panels use respective registration dates and are read-only',()=>{
 const h=setup();h.context.created=new Date(Date.now()-20*864e5).toISOString();h.run('journeyCustomerCreatedAt=created');
 const customer=h.run('journeySchedulePanel(data,false)');assert.match(h.allText(customer),/Days 16–30/);assert.match(h.allText(customer),/only consider another dispute if a specific error remains/);assert.equal(customer.querySelectorAll('button').length,0);
 h.context.created=new Date(Date.now()-40*864e5).toISOString();h.run('journeyAccounts.set(account,{created_at:created,is_owner:false})');h.el('journeyOwnerCustomer').value=account;h.data.report_id=account;
 const owner=h.run('journeySchedulePanel(data,true)');assert.match(h.allText(owner),/Response-driven review/);assert.equal(owner.querySelectorAll('button').length,0);assert(!h.allText(owner).includes(account));
 h.run('journeyReset()');h.data.report_id=null;assert.match(h.allText(h.run('journeySchedulePanel(data,false)')),/Planning date unavailable/);
});
test('both roadmap and case schedule are wired into previews without new automation',()=>{
 assert.match(html,/journeyCustomerCreatedAt=roadmapStartDate/);
 assert.match(html,/const schedule=journeySchedulePanel\(d,owner\)/);
 assert.match(html,/Response-driven review · no automatic repeat dispute/);
 assert.match(html,/No background task, submission, real response, or follow-up deadline is created/);
});
