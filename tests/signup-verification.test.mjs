import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=html.split('<script type="module">')[1].split('</script>')[0];
function between(start,end){
 const a=js.indexOf(start),b=js.indexOf(end,a);
 assert.ok(a>=0&&b>a,'Expected production source markers');
 return js.slice(a,b);
}
const source=[
 between('const views = [','async function showPortal()'),
 between('el(\'registerLink\').addEventListener','// The digest-bearing acknowledgement receipt'),
 between('// Signup confirmation UI:','el(\'resetForm\').addEventListener'),
].join('\n');
function setup(){
 let clock=1_000_000,signupError=null,resendError=null,loginError={code:'email_not_confirmed'},signupData={session:null},signupResolve=null,signupWait=null;
 const els=new Map();
 const get=id=>{
  if(els.has(id))return els.get(id);
  const classes=new Set(['hidden']);
  const node={id,value:'',textContent:'',checked:false,disabled:false,handlers:{},
   classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)},
   checkValidity:()=>true,focus(){this.focused=true;},
   setAttribute(k,v){this[k]=v;},querySelectorAll(){return [];},replaceChildren(){},append(){},addEventListener(k,fn){this.handlers[k]=fn;},reset(){
    if(id==='registerForm'){get('registerEmail').value='';get('registerPassword').value='';get('registerAgreement').checked=false;}
    if(id==='loginForm'){get('loginEmail').value='';get('loginPassword').value='';}
   }};
  els.set(id,node);return node;
 };
 const calls={signup:[],resend:[],signin:[],signout:[],dashboard:0};
 const noop=()=>{};
 const c=vm.createContext({
   document:{getElementById:get,createElement:()=>({value:'',textContent:''})},window:{scrollTo:noop},location:{origin:'https://development.example.invalid',pathname:'/'},
   Date:{now:()=>clock},setInterval:()=>1,clearInterval:noop,configured:true,
   onboardingVersion:'test',
   resetCompliance:noop,resetRoadmap:noop,resetOnboarding:noop,resetOwnerAgreements:noop,resetReportFiles:noop,resetIdiqStage:noop,resetSupport:noop,resetServiceGate:noop,resetBilling:noop,clearMarketing:noop,
   friendlyError:e=>e.message||'Something went wrong.',
   handle:async (_,fn)=>{try{await fn();}catch(e){get('message').textContent=e.message;}},
   openVerifiedPortal:async()=>{calls.dashboard++;},
   supabase:{auth:{
    signUp:async r=>{calls.signup.push(r);if(signupWait)await signupWait;return {data:signupData,error:signupError};},
    resend:async r=>{calls.resend.push(r);return {error:resendError};},
    signInWithPassword:async r=>{calls.signin.push(r);return {data:{user:null},error:loginError};},
    signOut:async r=>{calls.signout.push(r);return {error:null};}
   }}
 });
 vm.runInContext(source,c);
 const action=async(id,event='click')=>{await get(id).handlers[event]({preventDefault:noop});await new Promise(r=>setImmediate(r));};
 const open=id=>vm.runInContext("showView("+JSON.stringify(id)+")",c);
 const visible=id=>!get('portal').classList.contains('hidden')&&!get(id).classList.contains('hidden');
 const setRegistration=()=>{open('registerView');get('registerEmail').value='synthetic@example.invalid';get('registerPassword').value='synthetic-password';get('registerAgreement').checked=true;get('registerAgreement').handlers.change();};
 return {get,action,open,visible,setRegistration,calls,advance(ms){clock+=ms;vm.runInContext('updateVerificationButton()',c);},
  signupError:e=>signupError=e,resendError:e=>resendError=e,signupData:d=>signupData=d,
  delaySignup(){signupWait=new Promise(r=>signupResolve=r)},finishSignup(){signupResolve();}};
}
test('registration displays accessible dedicated verification screen with email and no automatic resend',async()=>{
 const h=setup();h.setRegistration();
 await h.action('registerForm','submit');
 assert.equal(h.visible('verificationView'),true);
 assert.equal(h.visible('loginView'),false);
 assert.equal(h.get('verificationEmail').value,'synthetic@example.invalid');
 assert.equal(h.get('registerPassword').value,'');
 assert.equal(h.get('verificationHeading').focused,true);
 assert.equal(h.get('resendVerification').disabled,true);
 assert.equal(h.get('registerSubmit').disabled,true);
 assert.equal(h.calls.signup.length,1);
 assert.equal(h.calls.resend.length,0);
 assert.equal(h.calls.dashboard,0);
 assert.equal(h.calls.signup[0].options.emailRedirectTo,'https://development.example.invalid/#portal');
});
test('resend is explicit, uses signup confirmation endpoint, cannot create a new registration, cooldown enforced',async()=>{
 const h=setup();h.setRegistration();await h.action('registerForm','submit');
 await h.action('verificationForm','submit');assert.equal(h.calls.resend.length,0);
 h.advance(61000);assert.equal(h.get('resendVerification').disabled,false);
 await h.action('verificationForm','submit');assert.equal(h.calls.resend.length,1);
 assert.equal(h.calls.resend[0].type,'signup');assert.equal(h.calls.resend[0].email,'synthetic@example.invalid');
 assert.equal(h.calls.signup.length,1);
 assert.match(h.get('verificationStatus').textContent,/If your account still needs verification/);
 await h.action('verificationForm','submit');assert.equal(h.calls.resend.length,1);
});
test('unconfirmed sign-in goes to verification screen; password cleared, no dashboard access',async()=>{
 const h=setup();h.open('loginView');h.get('loginEmail').value='test@example.invalid';h.get('loginPassword').value='test';
 await h.action('loginForm','submit');assert.equal(h.visible('verificationView'),true);assert.equal(h.get('loginPassword').value,'');assert.equal(h.calls.dashboard,0);
 await h.action('verificationBack');assert.equal(h.visible('loginView'),true);assert.equal(h.get('loginEmail').value,'test@example.invalid');
});
test('existing user can request a new link from sign-in without creating another account',async()=>{
 const h=setup();h.open('loginView');h.get('loginEmail').value='test@example.invalid';await h.action('verifyLink');
 assert.equal(h.visible('verificationView'),true);
 await h.action('verificationForm','submit');assert.equal(h.calls.signup.length,0);assert.equal(h.calls.resend.length,1);
 await h.action('verificationRegister');assert.equal(h.visible('registerView'),true);assert.equal(h.get('registerEmail').value,'');assert.equal(h.get('registerSubmit').disabled,true);
});
test('real registration failure stays on signup and does not falsely report verification',async()=>{
 const h=setup();h.signupError({code:'weak_password',message:'Choose a stronger password.',status:422});h.setRegistration();await h.action('registerForm','submit');
 assert.equal(h.visible('registerView'),true);assert.equal(h.visible('verificationView'),false);assert.match(h.get('registrationStatus').textContent,/stronger password/);
});
test('duplicate registration clicks and agreement checkbox changes cannot trigger two requests',async()=>{
 const h=setup();h.delaySignup();h.setRegistration();const first=h.action('registerForm','submit');
 await new Promise(r=>setImmediate(r));h.get('registerAgreement').checked=false;h.get('registerAgreement').handlers.change();h.get('registerAgreement').checked=true;h.get('registerAgreement').handlers.change();
 assert.equal(h.get('registerSubmit').disabled,true);
 await h.action('registerForm','submit');assert.equal(h.calls.signup.length,1);
 h.finishSignup();await first;
});
test('resend provider failures are generic; cooldown maintained',async()=>{
 const h=setup();h.open('loginView');h.get('loginEmail').value='test@example.invalid';await h.action('verifyLink');h.resendError({status:429,message:'PRIVATE PROVIDER INFO'});
 await h.action('verificationForm','submit');assert.match(h.get('verificationStatus').textContent,/Please wait/);assert.equal(h.get('resendVerification').disabled,true);
 assert.doesNotMatch(h.get('verificationStatus').textContent,/PRIVATE/);
});
test('immediate session response does not falsely claim a confirmation email was sent',async()=>{
 const h=setup();h.signupData({session:{user:{email_confirmed_at:'test'}}});h.setRegistration();await h.action('registerForm','submit');
 assert.equal(h.visible('loginView'),true);assert.equal(h.visible('verificationView'),false);assert.equal(h.calls.signout.length,1);assert.equal(h.calls.dashboard,0);
});
test('expired confirmation links have a separate path from recovery and markup has all controls once',()=>{
 assert.match(js,/if\(recoveryRequested\)\{/);
 assert.match(js,/else if\(authLinkError\)\{[\s\S]{0,220}showVerification\('','This confirmation link/);
 for(const id of ['verificationView','verificationHeading','verificationForm','verificationEmail','verificationStatus','resendVerification','verificationBack','verifyLink','registrationStatus'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert.match(html,/id="verificationStatus"[^>]*role="status"[^>]*aria-live="polite"/);
});
