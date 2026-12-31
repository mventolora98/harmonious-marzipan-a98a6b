import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=html.split('<script type="module">')[1].split('</script>')[0];
function between(start,end){const a=js.indexOf(start),b=js.indexOf(end,a);assert.ok(a>=0&&b>a);return js.slice(a,b);}
const source=[
 between('const views = [','async function showPortal()'),
 between('function friendlyError(error)','el(\'year\').textContent'),
 between("el('loginForm').addEventListener","// The digest-bearing acknowledgement receipt"),
 between("el('updatePasswordForm').addEventListener","el('signOutButton').addEventListener"),
 between("if (supabase) {\n  supabase.auth.onAuthStateChange","if(recoveryRequested){")
].join('\n');
const noop=()=>{};
function setup({updateError=null,logoutError=null,verified=true,pending=true}={}){
 const els=new Map(),calls={updates:0,signouts:0,signins:0};let authEvent;
 function get(id){
  if(els.has(id))return els.get(id);
  const classes=new Set(['hidden']);
  const node={id,value:'',textContent:'',className:'',handlers:{},disabled:false,
   classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)},
   focus(){node.focused=true;},querySelector(){return get(id+'-button');},
   setAttribute(k,v){this[k]=v;},querySelectorAll(){return [];},replaceChildren(){},append(){},addEventListener(k,fn){this.handlers[k]=fn;},reset(){if(id==='updatePasswordForm')get('newPassword').value='';}
  };
  els.set(id,node);return node;
 }
 const c=vm.createContext({
  document:{getElementById:get,createElement:()=>({value:'',textContent:''})},window:{scrollTo:noop},location:{pathname:'/'},history:{replaceState:noop},configured:true,
  recoveryVerified:verified,recoveryPending:pending,supportSessionUser:null,onboardingUser:null,ownerCheckSequence:0,
  resetCompliance:noop,resetRoadmap:noop,resetOnboarding:noop,resetOwnerAgreements:noop,resetReportFiles:noop,resetIdiqStage:noop,resetSupport:noop,resetServiceGate:noop,resetBilling:noop,clearMarketing:noop,leaveVerification:noop,
  showVerification:noop,openVerifiedPortal:async()=>{},setTimeout,
  supabase:{auth:{
   onAuthStateChange:fn=>{authEvent=fn;},
   updateUser:async()=>{calls.updates++;return {error:updateError};},
   signOut:async()=>{calls.signouts++;if(!logoutError)authEvent('SIGNED_OUT',null);return {error:logoutError};},
   signInWithPassword:async()=>{calls.signins++;return {data:{user:null},error:{message:'Test login rejected'}};}
  }}
 });
 vm.runInContext(source,c);
 vm.runInContext("showView('updatePasswordView')",c);
 get('newPassword').value='synthetic-test-password';
 const submit=async id=>{await get(id).handlers.submit({preventDefault:noop});await new Promise(r=>setImmediate(r));};
 const visible=id=>!get(id).classList.contains('hidden');
 return {get,calls,submit,visible,authEvent,run:s=>vm.runInContext(s,c)};
}
test('success banner located inside login panel, above form, styled, accessible and initially hidden',()=>{
 const login=html.slice(html.indexOf('id="loginView"'),html.indexOf('id="registerView"'));
 assert.match(login,/id="passwordResetSuccess" class="hidden" role="status" aria-live="polite" tabindex="-1"/);
 assert.ok(login.indexOf('Password successfully changed!')<login.indexOf('<form id="loginForm">'));
 assert.match(html,/#passwordResetSuccess \{background:#edf9f0/);
});
test('verified successful reset signs out, clears password, returns to login and displays confirmation',async()=>{
 const s=setup();await s.submit('updatePasswordForm');
 assert.equal(s.calls.updates,1);assert.equal(s.calls.signouts,1);assert.equal(s.get('newPassword').value,'');
 assert.equal(s.visible('loginView'),true);assert.equal(s.visible('passwordResetSuccess'),true);assert.equal(s.get('passwordResetSuccess').focused,true);
 assert.equal(s.run('recoveryPending'),false);assert.equal(s.run('recoveryVerified'),false);
 s.authEvent('SIGNED_OUT',null);
 assert.equal(s.visible('passwordResetSuccess'),true);
 await s.submit('loginForm');assert.equal(s.visible('passwordResetSuccess'),false);
});
test('rejected password updates do not sign out or show success',async()=>{
 const s=setup({updateError:{message:'Password update failed'}});await s.submit('updatePasswordForm');
 assert.equal(s.calls.signouts,0);assert.equal(s.visible('passwordResetSuccess'),false);
 assert.equal(s.visible('updatePasswordView'),true);assert.equal(s.get('message').textContent,'Password update failed');
});
test('signout error never claims normal success',async()=>{
 const s=setup({logoutError:{message:'Sign-out failed'}});await s.submit('updatePasswordForm');
 assert.equal(s.visible('passwordResetSuccess'),false);assert.match(s.get('message').textContent,/sign-out failed/);
});
test('unverified recovery cannot update password',async()=>{
 const s=setup({verified:false});await s.submit('updatePasswordForm');
 assert.equal(s.calls.updates,0);assert.equal(s.visible('passwordResetSuccess'),false);
});
test('new navigation removes stale successful reset banner',async()=>{
 const s=setup();await s.submit('updatePasswordForm');
 s.run("showView('resetView');showLogin();");assert.equal(s.visible('passwordResetSuccess'),false);
 const t=setup();await t.submit('updatePasswordForm');t.run("showHome();showLogin();");assert.equal(t.visible('passwordResetSuccess'),false);
});
