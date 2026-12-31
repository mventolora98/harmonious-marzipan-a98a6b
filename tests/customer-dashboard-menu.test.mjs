import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=html.split('<script type="module">')[1].split('</script>')[0];
function between(a,b){const i=js.indexOf(a),j=js.indexOf(b,i);assert.ok(i>=0&&j>i);return js.slice(i,j);}
const source=[
 between('const views = [','async function showPortal()'),
 between('function renderServiceGate(state)','function resetServiceGate()'),
 between('function activateDashboardPanel(name)','el(\'betaFeedbackForm\')'),
 between('function customerMenuOpen()','document.querySelectorAll(\'[data-go]\')')
].join('\n');
const menuMarkup=html.slice(html.indexOf('<nav id="customerDashboardMenu"'),html.indexOf('</nav>',html.indexOf('<nav id="customerDashboardMenu"')));
const items=[...menuMarkup.matchAll(/<button[^>]*data-panel="([^"]+)"[^>]*>([^<]+)/g)].map(m=>({name:m[1],label:m[2],initiallyHidden:/class="[^"]*hidden/.test(m[0])}));
const panels=[...html.matchAll(/<div class="dash-panel(?: hidden)?" data-section="([^"]+)"/g)].map(m=>m[1]).concat([...html.matchAll(/<div data-section="([^"]+)" class="dash-panel(?: hidden)?"/g)].map(m=>m[1]));
const noop=()=>{};
class Node {
 constructor(id='',classes=[]){this.id=id;this.classes=new Set(classes);this.children=[];this.parent=null;this.textContent='';this.attributes={};this.style={setProperty:(k,v)=>this.style[k]=v};this.dataset={};this.events={};this.disabled=false;this.focused=false;
 this.classList={contains:k=>this.classes.has(k),add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}
 replaceChildren(...nodes){this.children=[];this.textContent='';this.append(...nodes)}
 contains(n){return this===n||this.children.some(x=>x.contains(n))}
 querySelectorAll(q){const match=x=>q==='.dash-tab'?x.classes.has('dash-tab'):q==='.dash-panel'?x.classes.has('dash-panel'):false;return this.children.flatMap(x=>[...(match(x)?[x]:[]),...x.querySelectorAll(q)])}
 setAttribute(k,v){this.attributes[k]=String(v)}
 removeAttribute(k){delete this.attributes[k]}
 toggleAttribute(k,v){if(v)this.setAttribute(k,'');else this.removeAttribute(k)}
 addEventListener(k,v){this.events[k]=v}
 focus(){this.focused=true}
 scrollIntoView(o){this.scroll=o}
 getBoundingClientRect(){return {height:85,bottom:85}}
}
function setup({development=true,active=true,reduced=true}={}){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id)};
 const ids=['loginView','registerView','verificationView','resetView','updatePasswordView','onboardingView','dashboardView','ownerView'];
 ids.forEach(id=>{get('portal').append(get(id));get(id).classes.add('hidden')});
 const menu=get('customerDashboardMenu'),toggle=get('customerMenuToggle'),dashboard=get('dashboardView');
 menu.classes.add('hidden');toggle.classes.add('hidden');get('siteHeader').append(toggle,menu);
 const tabs=new Map(),sections=new Map();
 for(const data of items){const n=new Node('nav-'+data.name,['dash-tab']);n.textContent=data.label;n.dataset.panel=data.name;if(data.name==='notifications')n.dataset.panelLabel='Notifications';if(data.initiallyHidden&&!development)n.classes.add('hidden');if(data.name==='overview')n.classes.add('active');tabs.set(data.name,n);menu.append(n)}
 for(const name of panels){const n=new Node('panel-'+name,['dash-panel',...(name==='overview'?[]:['hidden'])]);n.dataset.section=name;sections.set(name,n);dashboard.append(n)}
 const events={},calls=[];
 const c=vm.createContext({
 document:{getElementById:get,createElement:()=>new Node(),querySelectorAll:q=>q==='.dash-panel'?[...sections.values()]:q==='.dash-tab'?[...tabs.values()]:[],querySelector:q=>q==='.dash-panel:not(.hidden)'?[...sections.values()].find(n=>!n.classes.has('hidden')):null,addEventListener:(k,v)=>events[k]=v},
 window:{scrollTo:noop,matchMedia:()=>({matches:reduced}),innerHeight:600,addEventListener:noop},
 developmentAI:development,gateActive:active,gatedSections:new Set(development?['reports','ai','disputes']:['reports','ai','disputes','mailing']),customerSupport:{},reportCustomerSeq:0,reportImportController:null,aiDashboardController:null,
 ...Object.fromEntries(['resetCompliance','resetRoadmap','resetOnboarding','resetOwnerAgreements','resetReportFiles','resetIdiqStage','resetSupport','resetServiceGate','resetBilling','clearMarketing','leaveVerification','resetDisputeTrackCustomer','clearSupport','clearProtectedLetters','resetCustomerInquirySamples','loadBilling','loadSupport','loadCustomerReportFiles','refreshCustomerMailings','loadPreviewNotifications','loadIdiqEnrollmentCustomer','loadIdiqAutoCustomer','resetIdiqEnrollmentCustomer','contractDemoLoadCustomer','contractDemoResetCustomer','journeyLoad','journeyResetSide','clearReviewState','clearAIAnalysis','clearReportImport','updateLetterSelection'].map(k=>[k,()=>calls.push(k)]))
 });
 vm.runInContext(source,c);
 const run=code=>vm.runInContext(code,c);
 return {get,run,tabs,sections,menu,toggle,events,calls,open:()=>toggle.events.click(),choose:name=>tabs.get(name).events.click(),visible:n=>!n.classes.has('hidden')};
}
test('single menu lives in the sticky header; each existing section is represented once and panel exists',()=>{
 assert.ok(html.indexOf('<nav id="customerDashboardMenu"')<html.indexOf('</header>'));
 assert.match(menuMarkup,/class="dash-tabs hidden"/);
 assert.match(html,/id="customerMenuToggle"[^>]*aria-expanded="false"[^>]*aria-controls="customerDashboardMenu"/);
 assert.equal(items.length,13);
 assert.equal(new Set(items.map(i=>i.name)).size,items.length);
 for(const i of items){assert.ok(panels.includes(i.name),i.name);}
});
test('menu stays hidden outside dashboard, opens on demand and closes on second press',()=>{
 const s=setup();s.run("showView('loginView')");s.open();assert.equal(s.visible(s.menu),false);assert.equal(s.visible(s.toggle),false);
 s.run("showView('dashboardView')");assert.equal(s.visible(s.toggle),true);assert.equal(s.visible(s.menu),false);
 s.open();assert.equal(s.toggle.attributes['aria-expanded'],'true');assert.equal(s.visible(s.menu),true);assert.equal(s.menu.style['--customer-menu-height'],'497px');
 s.open();assert.equal(s.visible(s.menu),false);assert.equal(s.toggle.attributes['aria-expanded'],'false');assert.equal(s.toggle.focused,true);
});
test('select each available section, update selected state, close menu and focus and scroll to actual panel',()=>{
 const s=setup();s.run("showView('dashboardView')");
 for(const {name} of items){s.open();s.choose(name);assert.equal(s.visible(s.menu),false,name);assert.equal(s.toggle.attributes['aria-expanded'],'false');assert.equal(s.tabs.get(name).attributes['aria-current'],'page');const p=s.sections.get(name);assert.equal(s.visible(p),true,name);assert.equal(p.focused,true);assert.equal(p.scroll.block,'start');assert.equal(p.scroll.behavior,'instant');assert.equal(p.style.scrollMarginTop,'97px');assert.equal([...s.sections.values()].filter(s.visible).length,1);}
});
test('normal motion uses smooth scroll',()=>{const s=setup({reduced:false});s.run("showView('dashboardView')");s.open();s.choose('settings');assert.equal(s.sections.get('settings').scroll.behavior,'smooth');});
test('locked features keep the existing Billing redirect and focus its panel, no bypass',()=>{
 const s=setup({active:false});s.run("showView('dashboardView');renderServiceGate('hold')");assert.equal(s.tabs.get('reports').attributes['data-requires-preview'],'');assert.equal(s.tabs.get('reports').attributes['aria-describedby'],'customerMenuAccessNote');
 s.open();s.choose('reports');assert.equal(s.visible(s.sections.get('reports')),false);assert.equal(s.sections.get('billing').focused,true);assert.equal(s.tabs.get('billing').attributes['aria-current'],'page');assert.ok(s.calls.includes('loadBilling'));
 s.run("renderServiceGate('active')");assert.equal(s.tabs.get('reports').attributes['data-requires-preview'],undefined);
});
test('production-hidden development features cannot be selected even with a direct event',()=>{
 const s=setup({development:false});s.run("showView('dashboardView')");s.open();for(const name of ['ai','support','report-files','notifications']){assert.equal(s.visible(s.tabs.get(name)),false);s.choose(name);assert.equal(s.visible(s.sections.get(name)),false);}
 assert.equal(s.visible(s.sections.get('overview')),true);
});
test('menu closes and stays hidden when switching to Owner Console, sign-out/login, home or onboarding',()=>{
 for(const destination of ["showView('ownerView')","showView('loginView')","showHome()","showView('onboardingView')"]){const s=setup();s.run("showView('dashboardView')");s.open();s.run(destination);assert.equal(s.visible(s.menu),false);assert.equal(s.visible(s.toggle),false);s.choose('reports');assert.equal(s.sections.get('reports').focused,false);}
});
test('Escape returns focus; outside click and keyboard focus leave dismiss the disclosure',()=>{
 const s=setup();s.run("showView('dashboardView')");s.open();let prevented=false;s.events.keydown({key:'Escape',preventDefault:()=>prevented=true});assert.equal(prevented,true);assert.equal(s.toggle.focused,true);assert.equal(s.visible(s.menu),false);
 s.open();s.events.click({target:s.tabs.get('overview')});assert.equal(s.visible(s.menu),true);s.events.click({target:s.get('home')});assert.equal(s.visible(s.menu),false);
 s.open();s.events.focusin({target:s.get('home')});assert.equal(s.visible(s.menu),false);
});
test('internal programmatic navigation also updates the current section and dismisses menu',()=>{
 const s=setup();s.run("showView('dashboardView')");s.open();s.run("activateDashboardPanel('notifications')");assert.equal(s.visible(s.menu),false);assert.equal(s.get('customerMenuCurrent').textContent,'Notifications');assert.equal(s.tabs.get('notifications').attributes['aria-current'],'page');assert.ok(s.calls.includes('resetCustomerInquirySamples'));
});
