import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('function bindOwnerConsoleMenu(){'),html.indexOf('bindOwnerConsoleMenu();')+'bindOwnerConsoleMenu();'.length);
const menuMarkup=html.slice(html.indexOf('<nav id="ownerConsoleMenu"'),html.indexOf('</nav>',html.indexOf('<nav id="ownerConsoleMenu"')));
const targets=[...menuMarkup.matchAll(/data-owner-target="([^"]+)"/g)].map(m=>m[1]);
class Node {
 constructor(id,hidden=false){this.id=id;this.classes=new Set(hidden?['hidden']:[]);this.events={};this.children=[];this.attributes={};this.style={setProperty:(k,v)=>this.style[k]=v};this.dataset={};this.classList={contains:k=>this.classes.has(k),add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};}
 append(n){n.parent=this;this.children.push(n)}
 contains(n){return this===n||this.children.some(x=>x.contains(n))}
 closest(){return this.classes.has('hidden')?this:this.parent?.closest()??null}
 querySelectorAll(){return this.children.filter(n=>n.dataset.ownerTarget)}
 addEventListener(k,fn){this.events[k]=fn}
 setAttribute(k,v){this.attributes[k]=v}
 click(){this.events.click?.()}
 focus(){this.focused=true}
 scrollIntoView(o){this.scroll=o}
 getBoundingClientRect(){return {height:80,bottom:80}}
}
function setup(){
 const nodes=new Map(),add=(id,hidden=false)=>{const n=new Node(id,hidden);nodes.set(id,n);return n;},el=id=>nodes.get(id);
 const portal=add('portal',true),owner=add('ownerView',true),header=add('siteHeader'),toggle=add('ownerMenuToggle',true),menu=add('ownerConsoleMenu',true),back=add('ownerMenuBack'),originalBack=add('ownerBack');
 portal.append(owner);header.append(toggle);header.append(menu);menu.append(back);owner.append(originalBack);
 for(const id of targets){const t=add(id),b=add('menu-'+id,true);b.dataset.ownerTarget=id;owner.append(t);menu.append(b)}
 let sync,backCalls=0;originalBack.addEventListener('click',()=>backCalls++);
 const events={},c=vm.createContext({el,document:{addEventListener:(k,fn)=>events[k]=fn},window:{innerHeight:600,addEventListener:()=>{},matchMedia:()=>({matches:true})},MutationObserver:class{constructor(fn){sync=fn}observe(){}}});
 vm.runInContext(source,c);
 const openOwner=()=>{portal.classList.remove('hidden');owner.classList.remove('hidden');sync()};
 return {el,portal,owner,header,toggle,menu,events,sync,openOwner,get backCalls(){return backCalls}};
}
test('menu is in shared header, targets are unique and inside owner console',()=>{
 const ownerHtml=html.slice(html.indexOf('id="ownerView"'),html.indexOf('<div id="message"'));
 assert.equal(new Set(targets).size,targets.length);assert.ok(targets.length>=20);
 for(const id of targets)assert.equal([...ownerHtml.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
 assert.ok(html.indexOf('id="ownerConsoleMenu"')<html.indexOf('</header>'));
});
test('menu is unavailable outside owner console, closes upon leaving it',()=>{
 const x=setup();x.toggle.click();assert.ok(x.menu.classes.has('hidden'));
 x.openOwner();assert.ok(!x.toggle.classes.has('hidden'));x.toggle.click();assert.equal(x.toggle.attributes['aria-expanded'],'true');
 x.owner.classes.add('hidden');x.sync();assert.ok(x.toggle.classes.has('hidden'));assert.ok(x.menu.classes.has('hidden'));
 x.openOwner();x.toggle.click();x.portal.classes.add('hidden');x.sync();assert.ok(x.menu.classes.has('hidden'));
});
test('all visible shortcuts navigate without changing target visibility',()=>{
 const x=setup();x.openOwner();
 for(const id of targets){x.toggle.click();const t=x.el(id);x.el('menu-'+id).click();assert.ok(t.focused);assert.equal(t.scroll.block,'start');assert.equal(t.style.scrollMarginTop,'92px');assert.ok(x.menu.classes.has('hidden'));assert.ok(!t.classes.has('hidden'));}
});
test('hidden feature cannot be accessed, even with a synthetic click',()=>{
 const x=setup();x.openOwner();x.el('ownerCompliance').classes.add('hidden');x.toggle.click();
 assert.ok(x.el('menu-ownerCompliance').classes.has('hidden'));x.el('menu-ownerCompliance').click();assert.equal(x.el('ownerCompliance').focused,undefined);assert.ok(!x.menu.classes.has('hidden'));
 x.el('ownerCompliance').classes.delete('hidden');x.sync();assert.ok(!x.el('menu-ownerCompliance').classes.has('hidden'));
});
test('escape, outside interaction, and dashboard return close menu',()=>{
 const x=setup();x.openOwner();x.toggle.click();x.events.keydown({key:'Escape',preventDefault(){}});assert.ok(x.toggle.focused);assert.ok(x.menu.classes.has('hidden'));
 x.toggle.click();x.events.click({target:x.owner});assert.ok(x.menu.classes.has('hidden'));
 x.toggle.click();x.events.focusin({target:x.menu});assert.ok(!x.menu.classes.has('hidden'));
 x.el('ownerMenuBack').click();assert.equal(x.backCalls,1);assert.ok(x.menu.classes.has('hidden'));
});
