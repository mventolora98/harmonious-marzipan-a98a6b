import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('function renderCustomerMailReview('),html.indexOf('async function refreshCustomerMailings(){'));
class Node {
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.events={};this.style={};this.attributes={};this.checked=false;this.disabled=false;this.open=false;}
 append(...items){this.children.push(...items);}
 replaceChildren(){this.children=[];}
 get childElementCount(){return this.children.length;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,v){this.events[k]=v;}
 async fire(k){await this.events[k]?.();}
 find(tag){return this.children.flatMap(n=>typeof n==='object'?[...(n.tag===tag?[n]:[]),...n.find(tag)]:[]);}
}
const setup=()=>{
 const container=new Node('div'),calls=[];let active=true;
 const context=vm.createContext({el:()=>container,mailNode:(t,v)=>new Node(t,v),document:{createTextNode:t=>t},mailTypeLabel:{dispute:'Dispute'},phase1Targets:{dispute:{experian:'Experian'}},phase1Letter:()=> 'Fictional letter',mailTime:v=>v,mailingRpc:async args=>{calls.push(args);return {id:'a',customer_preview_authorized_at:'time'};},refreshCustomerMailings:async()=>{calls.push('refresh')}});
 vm.runInContext(source,context);
 const row={id:'a',template_version:'sample-v1',status:'draft',letter_type:'dispute',recipient:'experian'};
 return {container,calls,row,render:rows=>context.renderCustomerMailReview(rows,()=>active),deactivate:()=>{active=false;}};
};
test('customer must open the letter and acknowledge the preview before sending',async()=>{
 const x=setup();x.render([x.row]);const [details]=x.container.find('details'),[checkbox]=x.container.find('input'),[button]=x.container.find('button');
 assert.ok(button.disabled);await button.fire('click');assert.equal(x.calls.length,0);
 details.open=true;await details.fire('toggle');assert.ok(!checkbox.disabled);assert.ok(button.disabled);
 checkbox.checked=true;await checkbox.fire('change');assert.ok(!button.disabled);
 await button.fire('click');assert.equal(x.calls[0].p_action,'authorize_preview');assert.equal(x.calls[0].p_letter_id,'a');assert.equal(x.calls[1],'refresh');
});
test('authorized drafts show waiting state and unsupported templates never render',()=>{
 const x=setup();x.render([{...x.row,customer_preview_authorized_at:'time'},{...x.row,id:'b',template_version:'live-v1'}]);assert.equal(x.container.find('article').length,1);assert.equal(x.container.find('button').length,0);assert.ok(x.container.find('p').some(n=>n.textContent.includes('Awaiting owner review')));
});
test('stale customer view cannot authorize even if UI was previously enabled',async()=>{
 const x=setup();x.render([x.row]);const [details]=x.container.find('details'),[check]=x.container.find('input'),[button]=x.container.find('button');
 details.open=true;await details.fire('toggle');check.checked=true;await check.fire('change');x.deactivate();await button.fire('click');assert.equal(x.calls.length,0);
});
