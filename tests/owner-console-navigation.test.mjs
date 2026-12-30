import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=html.split('<script type="module">')[1].split('</script>')[0];
function between(a,b){const start=js.indexOf(a),end=js.indexOf(b,start);assert.ok(start>=0&&end>start);return js.slice(start,end);}
const source=[
 between('const views = [','if(location.hostname==='),
 between('async function checkOwnerAccess()','// Lob sandbox test'),
 between('async function loadOwnerBetaFeedback()','let accessSeq=0;'),
 between("if (supabase) {\n  supabase.auth.onAuthStateChange","if(recoveryRequested){")
].join('\n');
const noop=()=>{};
const makeUser=(id='owner-fixture')=>({id,email:id+'@example.invalid',email_confirmed_at:'2026-12-30',created_at:'2026-12-30'});
const rows=[{email:'synthetic@example.invalid',email_verified:true,is_owner:false,created_at:'2026-12-30'}];
const feedback=[{category:'bug',area:'demo',description:'Fictional feedback',customer_email:'fixture@example.invalid',created_at:'2026-12-30'}];
const referrals=[{id:'fake-ref',contact_name:'Fictional referral',contact_email:'fixture@example.invalid',status:'new',referral_code:'demo',created_at:'2026-12-30'}];
const directory='creditpilot_owner_customers',beta='creditpilot_owner_beta_feedback',refs='creditpilot_owner_referrals';
const result=data=>({data,error:null});
class Node {
 constructor(id='',tag='div'){this.id=id;this.tag=tag;this.classes=new Set();this.children=[];this.parent=null;this.textContent='';this.attributes={};this.style={};this.value='';this.dataset={};this.events={};this.disabled=false;this.focused=false;
  this.classList={contains:k=>this.classes.has(k),add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}
 replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.textContent='';this.append(...nodes)}
 contains(n){return this===n||this.children.some(x=>x.contains(n))}
 closest(q){if(q==='.hidden'&&this.classes.has('hidden'))return this;return this.parent?.closest(q)||null}
 querySelectorAll(q){const match=x=>q==='[data-owner-jump]'&&x.dataset.ownerJump;return this.children.flatMap(x=>[...(match(x)?[x]:[]),...x.querySelectorAll(q)])}
 setAttribute(k,v){this.attributes[k]=v}
 addEventListener(k,v){this.events[k]=v}
 focus(){this.focused=true}
 scrollIntoView(o){this.scroll=o}
 text(){return this.textContent+this.children.map(c=>c.text()).join(' ')}
}
function setup({development=true}={}){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id)};
 const ids=['loginView','registerView','verificationView','resetView','updatePasswordView','onboardingView','dashboardView','ownerView'];
 const portal=get('portal');ids.forEach(id=>{portal.append(get(id));get(id).classList.add('hidden')});get('dashboardView').classList.remove('hidden');
 get('dashboardView').append(get('ownerOpen'));get('ownerView').append(get('ownerShortcuts'));
 const targets=[...html.matchAll(/data-owner-jump="([^"]+)"/g)].map(x=>x[1]);
 for(const id of targets){const target=get(id),button=new Node('goto-'+id,'button');button.dataset.ownerJump=id;button.classes.add('hidden');get('ownerShortcuts').append(button);get('ownerView').append(target);if(!development&&!['ownerDirectoryPanel','ownerAccessPanel','ownerSecurityPanel'].includes(id))target.classes.add('hidden');}
 get('ownerShortcuts').classes.add('hidden');
 let user=makeUser(),allowed=true,authEvent;
 const calls=[],waits=new Map(),pending=new Map(),initializers=[];
 const hold=name=>waits.set(name,(waits.get(name)||0)+1);
 const release=(name,data)=>{const r=pending.get(name)?.shift();assert.ok(r,'awaiting '+name);r(data)};
 async function call(name,args){
  calls.push({name,args});
  if(waits.get(name)>0){waits.set(name,waits.get(name)-1);return new Promise(resolve=>{if(!pending.has(name))pending.set(name,[]);pending.get(name).push(resolve)})}
  if(name==='getUser')return result({user});
  if(name==='creditpilot_is_owner')return result(allowed);
  if(name===directory)return result(rows);
  if(name===beta)return result(feedback);
  if(name===refs)return result(referrals);
  if(name==='creditpilot_owner_update_referral_status')return result(true);
  return result([]);
 }
 const mocks={
  document:{getElementById:get,createElement:t=>new Node('',t)},
  window:{scrollTo:noop,matchMedia:()=>({matches:true})},
  supabase:{auth:{getUser:()=>call('getUser'),onAuthStateChange:fn=>{authEvent=fn}},rpc:call},
  configured:true,recoveryPending:false,recoveryVerified:false,supportSessionUser:user.id,onboardingUser:null,onboardingSeq:0,developmentAI:development,
  idiqMfeFrame:null,idiqMfeController:null,resetIdiqMfe:()=>{initializers.push('mfeClosed');c.idiqMfeFrame=null;c.idiqMfeController=null},
  ownerSupport:{},showVerification:noop,openVerifiedPortal:async u=>{c.supportSessionUser=u.id;run("showView('dashboardView')")},setTimeout:noop,
 };
 for(const k of ['resetCompliance','resetRoadmap','resetOnboarding','resetOwnerAgreements','resetReportFiles','resetIdiqStage','resetSupport','resetServiceGate','resetBilling','clearMarketing','leaveVerification','initOwnerRoadmap','initOwnerMailings','initOwnerReportFiles','initJourneyOwner','startOwnerOperations','startCompliance','contractDemoLoadOwner','loadDisputeTrackOwner','loadIdiqEnrollmentOwner','loadIdiqAutoOwner','loadOwnerAgreements','loadSupport','loadMarketing','loadServiceAccess'])mocks[k]=()=>initializers.push(k);
 const c=vm.createContext(mocks);vm.runInContext(source,c);
 const run=code=>vm.runInContext(code,c);
 const flush=()=>new Promise(r=>setImmediate(r));
 const start=async()=>{await run('checkOwnerAccess()');await run('loadOwnerConsole()');await flush();};
 return {get,run,start,flush,calls,hold,release,initializers,targets,
  visible:id=>!get(id).closest('.hidden'),owner:v=>allowed=v,user:v=>user=v,
  auth:(event,session)=>{user=session?.user||null;authEvent(event,session)},
  button:id=>get('ownerShortcuts').children.find(x=>x.dataset.ownerJump===id),
  pending:name=>pending.get(name)?.length||0};
}
test('all shortcut destinations exist uniquely in the owner markup and initially hidden',()=>{
 const nav=html.slice(html.indexOf('<nav id="ownerShortcuts"'),html.indexOf('</nav>',html.indexOf('<nav id="ownerShortcuts"')));
 const ids=[...nav.matchAll(/data-owner-jump="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(ids.length,15);assert.equal(new Set(ids).size,ids.length);
 assert.match(nav,/class="owner-shortcuts hidden"/);
 for(const id of ids){assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);assert.match(nav,new RegExp('class="button outline hidden" data-owner-jump="'+id+'"'));}
});
test('verified owner can open directory and use shortcuts; navigation is not an RPC',async()=>{
 const s=setup();await s.start();assert.equal(s.visible('ownerView'),true);assert.equal(s.visible('ownerShortcuts'),true);assert.equal(s.get('ownerTotal').textContent,'1');assert.match(s.get('ownerCustomers').text(),/synthetic@/);
 const count=s.calls.length;s.button('ownerDirectoryPanel').events.click();assert.equal(s.calls.length,count);assert.equal(s.get('ownerDirectoryPanel').focused,true);assert.equal(s.get('ownerDirectoryPanel').scroll.behavior,'auto');
});
test('hidden development panels do not receive shortcuts, even after direct click',async()=>{
 const s=setup({development:false});await s.start();assert.equal(s.button('idiqStagePanel').classList.contains('hidden'),true);
 s.button('idiqStagePanel').events.click();assert.equal(s.get('idiqStagePanel').focused,false);assert.equal(s.button('ownerDirectoryPanel').classList.contains('hidden'),false);
});
test('navigation away closes an open staging MFE but staying in the viewer does not',async()=>{
 const s=setup();await s.start();s.run('idiqMfeFrame={}');s.button('idiqStageMfePanel').events.click();assert.ok(s.run('idiqMfeFrame'));s.button('ownerOperations').events.click();assert.equal(s.run('idiqMfeFrame'),null);assert.ok(s.initializers.includes('mfeClosed'));
});
test('non-owner denied before directory RPC',async()=>{
 const s=setup();s.owner(false);await s.run('loadOwnerConsole()');await s.flush();assert.equal(s.visible('ownerView'),false);assert.equal(s.calls.some(x=>x.name===directory),false);assert.match(s.get('message').textContent,/Owner access could not be verified/);
});
test('unverified or mismatched account denied before directory RPC',async()=>{
 for(const user of [{id:'owner-fixture'},{...makeUser('another-account')}]){const s=setup();s.user(user);await s.run('loadOwnerConsole()');assert.equal(s.visible('ownerView'),false);assert.equal(s.calls.some(x=>x.name===directory),false);assert.equal(s.visible('loginView'),true);}
});
test('late directory response after navigation home is ignored',async()=>{
 const s=setup();s.hold(directory);const pending=s.run('loadOwnerConsole()');await s.flush();assert.equal(s.pending(directory),1);
 s.run('showHome()');s.release(directory,result(rows));await pending;assert.equal(s.visible('ownerView'),false);assert.equal(s.get('ownerCustomers').text(),'');assert.equal(s.get('ownerTotal').textContent,'—');
});
test('late directory response after sign out is ignored',async()=>{
 const s=setup();s.hold(directory);const pending=s.run('loadOwnerConsole()');await s.flush();s.auth('SIGNED_OUT',null);s.release(directory,result(rows));await pending;assert.equal(s.visible('loginView'),true);assert.equal(s.get('ownerCustomers').text(),'');
});
test('different signed-in account invalidates directory and clears counts',async()=>{
 const s=setup();s.hold(directory);const pending=s.run('loadOwnerConsole()');await s.flush();s.auth('SIGNED_IN',{user:makeUser('new-account')});s.release(directory,result(rows));await pending;assert.equal(s.visible('ownerView'),false);assert.equal(s.get('ownerCustomers').text(),'');
});
test('last request wins; delayed old response does not replace newer directory',async()=>{
 const s=setup();s.hold(directory);const pending=s.run('loadOwnerConsole()');await s.flush();await s.run('loadOwnerConsole()');s.release(directory,result([{email:'stale@example.invalid'}]));await pending;assert.match(s.get('ownerCustomers').text(),/synthetic@/);assert.doesNotMatch(s.get('ownerCustomers').text(),/stale@/);
});
test('failed refresh clears the owner screen rather than retaining prior directory',async()=>{
 const s=setup();await s.start();s.hold(directory);const pending=s.run('loadOwnerConsole()');await s.flush();s.release(directory,{error:{message:'offline'}});await pending;assert.equal(s.visible('loginView'),true);assert.equal(s.get('ownerCustomers').text(),'');assert.match(s.get('message').textContent,/Unable to load owner records/);
});
test('leaving owner screen erases directory, feedback and referral content',async()=>{
 const s=setup();await s.start();assert.match(s.get('ownerBetaItems').text(),/Fictional feedback/);assert.match(s.get('ownerReferralItems').text(),/Fictional referral/);
 s.run("showView('dashboardView')");for(const id of ['ownerCustomers','ownerBetaItems','ownerReferralItems','refPartnerBreakdown'])assert.equal(s.get(id).text(),'');assert.equal(s.visible('ownerShortcuts'),false);assert.equal(s.run('referralRows.length'),0);
});
test('late supplemental reads after exit are ignored',async()=>{
 const s=setup();s.hold(beta);s.hold(refs);await s.start();assert.equal(s.pending(beta),1);assert.equal(s.pending(refs),1);
 s.run("showView('dashboardView')");s.release(beta,result(feedback));s.release(refs,result(referrals));await s.flush();
 assert.equal(s.get('ownerBetaItems').text(),'');assert.equal(s.get('ownerReferralItems').text(),'');
});
test('detached referral form cannot submit after sign-out',async()=>{
 const s=setup();await s.start();const card=s.get('ownerReferralItems').children[0];const select=card.children.find(x=>x.tag==='label').children[0];select.value='closed';
 s.run("showView('loginView')");await select.events.change();assert.equal(s.calls.some(x=>x.name==='creditpilot_owner_update_referral_status'),false);
});
test('owner role check cannot reveal button when view changed during await',async()=>{
 const s=setup();s.hold('creditpilot_is_owner');const check=s.run('checkOwnerAccess()');await s.flush();s.run('showHome()');s.release('creditpilot_is_owner',result(true));await check;assert.equal(s.get('ownerOpen').classList.contains('hidden'),true);
});
