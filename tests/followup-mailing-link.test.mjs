import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/review/creditpilot_followup_mailing_preview.sql',import.meta.url),'utf8');
const code=html.slice(html.indexOf('const journeyVersion='),html.indexOf('\nif (supabase) {',html.indexOf('const journeyVersion=')));
const caseId='11111111-1111-4111-8111-111111111111',target='22222222-2222-4222-8222-222222222222';
const ids=['DEMO-1042','DEMO-2077','DEMO-4055'];
const row=(status='draft')=>({case_id:caseId,finding_id:ids[1],template_version:'followup-sample-v1',recipient:'experian',status,created_at:'2026-12-30',approved_at:status==='draft'?null:'2026-12-30'});
const packet=rows=>({version:'followup-mail-v1',rows});
class Node{
 constructor(tag='div'){this.tag=tag;this.children=[];this.textContent='';this.value='';this.checked=false;this.disabled=false;this.style={};this.events={};this.classList={contains:()=>false};}
 append(...a){this.children.push(...a)} prepend(...a){this.children.unshift(...a)} replaceChildren(...a){this.children=a} addEventListener(k,fn){this.events[k]=fn} setAttribute(){} querySelectorAll(t){return this.children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.querySelectorAll(t)])}
}
function setup(){
 const nodes={},el=k=>nodes[k]??=new Node(),calls=[];
 const ctx=vm.createContext({el,developmentAI:true,document:{createElement:t=>new Node(t),querySelector:()=>new Node()},disputeTrackFindings:Object.fromEntries(ids.map(id=>[id,{name:id}])),mailOwnerReady:true,mailCustomerUser:target,phase1IsVisible:()=>true,mailTime:v=>v,caseId,target,supabase:{rpc:async(name,args)=>{calls.push({name,args:JSON.parse(JSON.stringify(args))});return {data:packet([row()]),error:null};}}});
 const run=x=>vm.runInContext(x,ctx);run(code);
 el('journeyOwnerCustomer').value=target;el('mailOwnerCustomer').value=target;
 run("journeyRecords.owner={};journeyAccounts.set(target,{is_owner:false});");
 return {ctx,run,el,calls};
}
test('owner evidence review and explicit preview precede a case-scoped save',async()=>{
 const h=setup();
 h.run("journeyShowRound([{id:'DEMO-2077',caseId,field:'September payment history',baseline:'30 days late',comparison:'Current',followup:'30 days late',next:'evidence',evidence:'Posting records',result:journeyStoredResult('DEMO-2077','closed','sample_unchanged')}]);journeyControls(true)");
 const root=h.el('journeyOwnerContent'),[check]=root.querySelectorAll('input'),[preview,save]=root.querySelectorAll('button');
 assert(save.disabled);await save.events.click();assert.equal(h.calls.length,0);
 check.checked=true;check.events.change();assert(save.disabled);await save.events.click();assert.equal(h.calls.length,0);
 preview.events.click();assert(!save.disabled);check.checked=false;check.events.change();assert(save.disabled);
 check.checked=true;check.events.change();preview.events.click();h.el('journeyOwnerCustomer').value='other';await save.events.click();assert.equal(h.calls.length,0);
 h.el('journeyOwnerCustomer').value=target;await save.events.click();
 assert.deepEqual(h.calls[0],{name:'creditpilot_preview_followup_mail',args:{p_action:'create',p_customer_id:target,p_case_id:caseId,p_evidence_reviewed:true}});
 assert(save.disabled);await save.events.click();assert.equal(h.calls.filter(x=>x.args.p_action==='create').length,1);
});
test('validate approved customer rows, reject drafts, duplicates, unknown findings and malformed IDs',()=>{
 const h=setup();const valid=(rows,owner)=>{h.ctx.data=packet(rows);return h.run('followupValidate(data,'+owner+')')!==null;};
 assert(valid([row()],true));assert(!valid([row()],false));assert(valid([row('approved')],false));
 assert(!valid([row(),row()],true));assert(!valid([{...row(),case_id:'invalid'}],true));assert(!valid([{...row(),finding_id:'unknown'}],true));assert(!valid([{...row(),recipient:'other'}],true));assert(!valid([{...row('approved'),approved_at:null}],false));
});
test('customer uses mine only and sees no action controls',async()=>{
 const h=setup();h.ctx.supabase.rpc=async(name,args)=>{h.calls.push({name,args:JSON.parse(JSON.stringify(args))});return {data:packet([row('approved')])};};
 await h.run('loadFollowupQueue(false)');
 assert.deepEqual(h.calls,[{name:'creditpilot_preview_followup_mail',args:{p_action:'mine'}}]);
 const root=h.el('followupCustomerRows');assert.equal(root.querySelectorAll('button').length,0);assert.equal(root.querySelectorAll('input').length,0);assert.match(root.querySelectorAll('pre')[0].textContent,/no actual letter is mailed/);
});
test('owner approval requires checked evidence, uses exact case and account scope',async()=>{
 const h=setup();await h.run('loadFollowupQueue(true)');
 const root=h.el('followupOwnerRows'),[check]=root.querySelectorAll('input'),[approve]=root.querySelectorAll('button');
 assert(approve.disabled);approve.events.click();assert.equal(h.calls.length,1);
 check.checked=true;check.events.change();assert(!approve.disabled);approve.events.click();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.calls[1],{name:'creditpilot_preview_followup_mail',args:{p_action:'approve',p_case_id:caseId,p_evidence_reviewed:true,p_customer_id:target}});
});
test('late response after owner account switch is never rendered',async()=>{
 const h=setup();let finish;h.ctx.supabase.rpc=()=>new Promise(resolve=>finish=resolve);
 const pending=h.run('loadFollowupQueue(true)');h.el('mailOwnerCustomer').value='other';h.run('resetFollowupSide(true)');finish({data:packet([row()])});await pending;
 assert.equal(h.el('followupOwnerRows').children.length,0);
});
test('private ledger is idempotent, case- and owner-scoped, approved-only and never a provider dispatch',()=>{
 for(const pattern of [/case_id uuid primary key/,/enable row level security/,/revoke all on table .* from public, anon, authenticated, service_role/,/verified_actor\(\)/,/creditpilot_is_owner\(\) is distinct from true/,/r.customer_id=target/,/c.status='closed' and c.outcome='sample_unchanged'/,/for update of c/,/on conflict\(case_id\) do nothing/,/owner_view or f.approved_at is not null/,/security invoker set search_path = ''/])assert.match(sql,pattern);
 assert.doesNotMatch(sql,/http_post|net\.http|lob_letter_id|postal_address/i);
});
