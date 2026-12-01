'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const at=1_000_000;
const counts=()=>({correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0});
function active(){return {
 id:'historical-active',expiresAt:at+60000,phase:'active',mode:'train',
 refs:[{bankId:'physics',id:'question-old',revision:1}],
 issued:0,answered:0,current:null,counts:counts()
};}
function fixture(state){
 let plans=0;
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>{plans++;return [{
   bankId:'physics',id:'question-new',revision:1
  }]},present:async()=>{},grade:async()=>{}},
  store:{capabilities:{atomicAccountTransactions:true,
   durableAcrossRestarts:true,sharedAcrossWorkers:true},
   transact:async(_key,fn)=>fn(state)},now:()=>at
 });
 return {start:()=>gate.createSession({context:{},
  bankId:'physics',requestedCount:1}),plans:()=>plans};
}
const clean=()=>({lastClockAt:null,lastRevealAt:null,
 starts:[],reveals:[],sessions:[]});
test('stored session index getters cannot hide an existing active session',async()=>{
 const state=clean();state.sessions=[active()];
 let reads=0;
 Object.defineProperty(state.sessions,0,{configurable:true,get(){
  reads++;return {id:'fake-historical',expiresAt:at+60000,
   phase:'completed'};
 }});
 const f=fixture(state);
 await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.plans(),0);
});
test('quota event getter arrays fail before they can rewrite recorded history',async()=>{
 for(const field of ['starts','reveals']){
  const state=clean();
  state[field]=[at-1000];
  state.lastClockAt=at-1000;
  if(field==='reveals')state.lastRevealAt=at-1000;
  let reads=0;
  Object.defineProperty(state[field],0,{configurable:true,get(){
   reads++;return at-1000;
  }});
  const f=fixture(state);
  await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
  assert.equal(reads,0);
  assert.equal(f.plans(),0);
 }
});
test('stored issued identity histories cannot use accessor-backed array entries',async()=>{
 const state=clean();
 const past={id:'historic',expiresAt:at+60000,phase:'completed',
  issuedInstanceIds:['B'.repeat(32)]};
 state.sessions=[past];
 let reads=0;
 Object.defineProperty(past.issuedInstanceIds,0,{configurable:true,
  get(){reads++;return 'B'.repeat(32)}});
 const f=fixture(state);
 await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.plans(),0);
});
test('valid historical completed sessions and physical event histories remain compatible',async()=>{
 const state=clean();
 state.sessions=[{id:'historic',expiresAt:at+60000,phase:'completed'}];
 state.starts=[at-1000];state.lastClockAt=at-1000;
 const f=fixture(state);
 assert.equal((await f.start()).status,'started');
 assert.equal(f.plans(),1);
});
