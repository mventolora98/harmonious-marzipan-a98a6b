import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.split('// Automatic enrollment matching: server-generated fictional events only.')[1].split('// Persistent fictional enrollment preview.')[0];
function setup({dev=true,owner=false,fail=false,defer=false}={}){
 const nodes=new Map();
 let state='not_started',replays=0,exceptions=0,release;
 const el=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:true,classList:{contains:()=> id==='ownerView'?!owner:id==='dashboardView'?owner:false},addEventListener(){}});return nodes.get(id)};
 const calls=[];
 const rpc=async(name,args)=>{
  calls.push([name,args]);
  if(defer)await new Promise(r=>release=r);
  if(fail)return {error:true};
  if(name==='creditpilot_preview_idiq_auto_owner')return {data:{waiting:1,matched:3,exceptions:1,replays:2}};
  let outcome=null;
  if(args.p_action==='start'&&state==='not_started')state='waiting';
  if(args.p_action==='match'){outcome=state==='matched'?'duplicate':'matched';if(state==='matched')replays++;state='matched';}
  if(args.p_action==='unmatched'){outcome='unmatched';exceptions++;}
  return {data:{state,exception_count:exceptions,replay_count:replays,last_outcome:outcome,matched_at:state==='matched'?'2026-12-28':null}};
 };
 const context=vm.createContext({el,developmentAI:dev,document:{querySelector:()=>({classList:{contains:()=>false}})},supabase:{rpc}});
 vm.runInContext(source,context);
 return {el,calls,context,getRelease:()=>release};
}
test('one action starts and matches automatically, then replays without another link',async()=>{
 const {el,calls,context}=setup();
 await vm.runInContext("loadIdiqAutoCustomer('run')",context);
 assert.deepEqual(calls.map(x=>x[1].p_action),['start','match']);
 assert.equal(el('idiqAutoState').textContent,'Fictional enrollment matched');
 assert.equal(el('idiqAutoRun').disabled,true);
 await vm.runInContext("loadIdiqAutoCustomer('replay')",context);
 assert.equal(el('idiqAutoReplays').textContent,'1');
 assert.match(el('idiqAutoStatus').textContent,/Duplicate test delivery ignored/);
 await vm.runInContext("loadIdiqAutoCustomer('unmatched')",context);
 assert.equal(el('idiqAutoExceptions').textContent,'1');
 assert.equal(el('idiqAutoState').textContent,'Fictional enrollment matched');
});
test('owner sees only aggregate metrics',async()=>{
 const {el,context}=setup({owner:true});
 await vm.runInContext('loadIdiqAutoOwner()',context);
 assert.equal(el('idiqAutoOwnerMatched').textContent,'3');
 assert.equal(el('idiqAutoOwnerExceptions').textContent,'1');
});
test('production and wrong view cannot call preview RPC',async()=>{
 const a=setup({dev:false});await vm.runInContext("loadIdiqAutoCustomer('run');loadIdiqAutoOwner()",a.context);assert.equal(a.calls.length,0);
 const b=setup();await vm.runInContext('loadIdiqAutoOwner()',b.context);assert.equal(b.calls.length,0);
});
test('error does not falsely show a linked account',async()=>{
 const {el,context}=setup({fail:true});
 await vm.runInContext("loadIdiqAutoCustomer('run')",context);
 assert.equal(el('idiqAutoState').textContent,'Preview unavailable');
 assert.equal(el('idiqAutoRefresh').disabled,false);
});
test('reset prevents stale response from rendering after navigation or logout',async()=>{
 const a=setup({defer:true});
 const result=vm.runInContext("loadIdiqAutoCustomer('run')",a.context);
 vm.runInContext('resetIdiqAutoCustomer()',a.context);a.getRelease()();await result;
 assert.equal(a.el('idiqAutoState').textContent,'Checking…');
 assert.equal(a.calls.length,1);
});
