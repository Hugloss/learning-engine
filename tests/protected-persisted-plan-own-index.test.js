'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const now=1_000_000;
const historical=()=>({id:'historic',expiresAt:now+60000,
 phase:'completed',mode:'train',
 refs:[{bankId:'physics',id:'question-old',revision:1}],
 issued:1,answered:1,current:null,
 counts:{correct:1,incorrect:0,partial:0,'needs-review':0,ungraded:0}});
function fixture(row){
 let plans=0;
 const state={lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],sessions:[row]};
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>{plans++;return [{bankId:'physics',id:'new-question',revision:1}]},
   present:async()=>{},grade:async()=>{}},
  store:{capabilities:{atomicAccountTransactions:true,
   durableAcrossRestarts:true,sharedAcrossWorkers:true},
   transact:async(_key,fn)=>fn(state)},now:()=>now
 });
 return {start:()=>gate.createSession({context:{},bankId:'physics',
  requestedCount:1}),plans:()=>plans};
}
test('stored private plan index getter cannot fabricate a validated historical question',async()=>{
 const row=historical();let reads=0;
 Object.defineProperty(row.refs,0,{configurable:true,get(){
  reads++;return {bankId:'physics',id:'fabricated',revision:1};
 }});
 const f=fixture(row);
 await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.plans(),0);
});
test('stored physical plan entries still use their real positions despite forged iterators',async()=>{
 const row=historical();let iterated=0;
 row.refs[Symbol.iterator]=function*(){
  iterated++;yield {bankId:'physics',id:'fabricated',revision:1};
 };
 const f=fixture(row);
 assert.equal((await f.start()).status,'started');
 assert.equal(f.plans(),1);
 assert.equal(iterated,0);
});
