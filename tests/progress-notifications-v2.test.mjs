import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/review/creditpilot_progress_notifications_v2.sql',import.meta.url),'utf8');
const code=html.slice(html.indexOf('const previewNotificationTypes='),html.indexOf('// Automatic enrollment matching:',html.indexOf('const previewNotificationTypes=')));
const kinds=['mail_simulated_queued','mail_simulated_transit','followup_approved','followup_queued','followup_transit','followup_delivered','followup_cancelled','planning_day16','planning_day31','case_followup','case_followup','case_followup'];
const date='2026-12-30T12:00:00Z';
const sourceId=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const makeItems=()=>kinds.map((event_kind,i)=>({event_kind,source_id:sourceId(i),occurred_at:date,read_at:null,finding_id:i>=2&&i<=6||i>=9?'DEMO-1042':null,letter_type:i<2?'dispute':null,recipient:i<2?'experian':null,case_outcome:i>=9?['sample_matches','sample_unchanged','sample_unavailable'][i-9]:null}));
class Node{
 constructor(tag='div',value=''){this.tag=tag;this.textContent=value??'';this.hidden=false;this.disabled=false;this.children=[];this.events={};this.attributes={};this.classList={contains:k=>k==='hidden'&&this.hidden,add:k=>{if(k==='hidden')this.hidden=true},toggle:(k,v)=>{if(k==='hidden')this.hidden=v}};}
 append(...a){this.children.push(...a)} replaceChildren(...a){this.children=a} querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)])} addEventListener(k,f){this.events[k]=f} setAttribute(k,v){this.attributes[k]=v}
}
function setup(){
 const nodes={},calls=[],nav=[],items=makeItems(),el=k=>nodes[k]??=new Node();
 const response=()=>({version:'progress-notifications-v2',unread_count:items.filter(x=>!x.read_at).length,notifications:structuredClone(items)});
 const ctx=vm.createContext({el,developmentAI:true,document:{querySelector:()=>el('notificationsPanel'),addEventListener(){},visibilityState:'visible'},reportNode:(t,v)=>new Node(t,v),reportDate:x=>x,disputeTrackFindings:{'DEMO-1042':{name:'Example Bank'}},phase1Targets:{dispute:{experian:'Experian'}},activateDashboardPanel:x=>nav.push(x),setInterval:()=>1,clearInterval(){},supabase:{rpc:async(name,args)=>{calls.push({name,args:JSON.parse(JSON.stringify(args))});if(args.p_action==='mark_read'){const item=items.find(i=>i.source_id===args.p_source_id&&i.event_kind===args.p_event_kind);if(item)item.read_at=date;}if(args.p_action==='mark_all')for(const i of items)i.read_at=date;return {data:response(),error:null};}}});
 const run=x=>vm.runInContext(x,ctx);run(code);return {ctx,run,items,el,calls,nav,response};
}
const contents=n=>[n.textContent,...n.children.map(contents)].join(' ');
test('all new milestones and distinct saved result states render clear fictional language',async()=>{
 const h=setup();assert(await h.run('loadPreviewNotifications()'));const root=h.el('previewNotificationsList');
 assert.equal(root.children.length,12);assert.equal(h.el('previewNotificationsBadge').textContent,'12');
 for(const title of ['Sample letter queued','Simulated transit recorded','Follow-up sample approved','Follow-up sample queued','Follow-up simulated in transit','Follow-up simulated delivery','Follow-up sample cancelled','First-round planning window opened','Response-driven review window opened','Sample correction observed','Sample follow-up review needed','Awaiting comparable sample results'])assert(contents(root).includes(title),title);
 assert.match(contents(root.children[0]),/No physical mail/);assert.match(contents(root.children[8]),/No next dispute is scheduled/);assert.match(contents(root.children[10]),/additional evidence/);
 assert(h.calls.every(c=>c.name==='creditpilot_preview_notifications_v2'));
});
test('automatic refresh preserves active card controls, read status and correct destination',async()=>{
 const h=setup();await h.run('loadPreviewNotifications()');const first=h.el('previewNotificationsList').children[0],open=first.querySelectorAll('button')[0];
 await h.run("loadPreviewNotifications({p_action:'list'},true)");assert.equal(h.el('previewNotificationsList').children[0],first);
 open.events.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(h.calls.at(-1).args.p_action,'mark_read');assert.equal(h.nav.at(-1),'mailing');assert.equal(h.el('previewNotificationsBadge').textContent,'11');
 await h.run("loadPreviewNotifications({p_action:'mark_all'})");assert.equal(h.el('previewNotificationsBadge').hidden,true);assert(h.el('previewNotificationsReadAll').disabled);
});
test('planning reminders link to overview and case results link to report files',async()=>{
 const h=setup();await h.run('loadPreviewNotifications()');
 for(const [index,path] of [[7,'overview'],[9,'report-files']]){
  const button=h.el('previewNotificationsList').children[index].querySelectorAll('button')[0];button.events.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(h.nav.at(-1),path);
 }
});
test('unrecognized packets, invalid IDs, duplicate events and inconsistent unread counts fail closed',()=>{
 const h=setup();for(const mutate of [d=>d.version='old',d=>d.notifications[0].event_kind='bad',d=>d.notifications[0].source_id='invalid',d=>d.notifications[0].occurred_at='bad',d=>d.notifications.push(d.notifications[0]),d=>d.unread_count=0]){
  const data=h.response();mutate(data);h.ctx.packet=data;assert.equal(h.run('previewNotificationValid(packet)'),false);
 }
 h.ctx.packet=h.response();assert.equal(h.run('previewNotificationValid(packet)'),true);
});
test('old account card cannot operate after session reset; delayed response cannot render',async()=>{
 const h=setup();await h.run('loadPreviewNotifications()');const card=h.el('previewNotificationsList').children[0],open=card.querySelectorAll('button')[0],mark=card.querySelectorAll('button')[1];
 let done;h.ctx.supabase.rpc=()=>new Promise(resolve=>done=resolve);const pending=h.run('loadPreviewNotifications()');h.run('resetPreviewNotifications()');open.events.click();mark.events.click();done({data:h.response()});assert.equal(await pending,false);assert.equal(h.el('previewNotificationsList').children.length,0);assert.equal(h.nav.length,0);
});
test('server derives events from scoped timestamped records, not arbitrary payloads; no dispatch',()=>{
 for(const pattern of [/notification_events\(p_user\)/,/r.customer_id=p_user/,/f.approved_at is not null/,/c.status='closed' and c.outcome='sample_unchanged'/,/v.occurred_at is not null/,/m.lob_letter_id is null and m.lob_attempted_at is null/,/u.id=p_user/,/America\/New_York/,/notification_events_v2\(u\)/,/verified_actor\(\)/,/onboarding_status\(\)/,/on conflict\(user_id,event_kind,source_id\) do nothing/,/revoke all on function creditpilot_preview_private.notification_events_v2\(uuid\) from public,anon,authenticated,service_role/,/security invoker set search_path = ''/])assert.match(sql,pattern);
 assert.doesNotMatch(sql,/net\.http|http_post|send_email|send_sms|cron\.schedule/i);
 for(const kind of new Set(kinds))assert(sql.includes("'"+kind+"'"),kind);
});
