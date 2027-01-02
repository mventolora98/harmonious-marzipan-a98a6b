import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf("el('letterSubmitReview').addEventListener"),html.indexOf("el('letterDemoClear').addEventListener"));
function setup(){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:false,classes:new Set(),classList:{contains:k=>nodes.get(id).classes.has(k),remove:k=>nodes.get(id).classes.delete(k)},addEventListener:(k,cb)=>{nodes.get(id)[k]=cb;},scrollIntoView(){}});return nodes.get(id)};
 get('letterReviewProgress').classes.add('hidden');const calls=[];let resolve;
 const ctx=vm.createContext({el:get,developmentAI:true,gateActive:true,reviewSelection:{source:'examples',ids:['ex1','eq1']},letterSeq:1,customerDashboardVisible:()=>true,letterReviewLabels:{pending:'Awaiting CreditPilot AI review'},letterReviewRpc:args=>{calls.push(args);return new Promise(r=>resolve=r);},activateDashboardPanel:()=>{}});
 vm.runInContext(src,ctx);
 return {ctx,get,calls,resolve:v=>resolve(v)};
}
test('button submits exact generated selection, then shows pending status',async()=>{
 const x=setup(),button=x.get('letterSubmitReview');const done=button.click();
 assert.ok(button.disabled);assert.equal(x.calls[0].p_action,'submit');assert.equal(x.calls[0].p_source,'examples');assert.deepEqual(Array.from(x.calls[0].p_ids),['ex1','eq1']);
 x.resolve({id:'test',status:'pending'});await done;
 assert.match(x.get('letterSubmitReviewStatus').textContent,/Awaiting CreditPilot AI review/);assert.ok(!x.get('letterReviewProgress').classes.has('hidden'));
});
test('no request when access is locked or there is no generated selection',async()=>{
 const x=setup();x.ctx.gateActive=false;await x.get('letterSubmitReview').click();assert.equal(x.calls.length,0);
 x.ctx.gateActive=true;x.ctx.reviewSelection=null;await x.get('letterSubmitReview').click();assert.equal(x.calls.length,0);
});
test('stale response after selection changes cannot update new preview',async()=>{
 const x=setup();const done=x.get('letterSubmitReview').click();x.ctx.letterSeq++;x.get('letterSubmitReviewStatus').textContent='New selection';
 x.resolve({id:'test',status:'pending'});await done;assert.equal(x.get('letterSubmitReviewStatus').textContent,'New selection');assert.ok(x.get('letterReviewProgress').classes.has('hidden'));
});
test('owner queue and customer history live in their respective dashboards',()=>{
 assert.ok(html.includes('data-owner-target="ownerLetterReview"'));assert.match(html,/id="ownerLetterReviewRows"/);assert.match(html,/id="customerLetterReviewRows"/);assert.match(html,/reviewId:row.id/);
});
