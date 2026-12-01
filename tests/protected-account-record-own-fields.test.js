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
 let plans=0;const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>{plans++;return [{
   bankId:'physics',id:'question-new',revision:1}]},
   present:async()=>{},grade:async()=>{}},
  store:{capabilities:{atomicAccountTransactions:true,
   durableAcrossRestarts:true,sharedAcrossWorkers:true},
   transact:async(_key,fn)=>fn(state)},now:()=>at
 });
 return {start:()=>gate.createSession({context:{},
  bankId:'physics',requestedCount:1}),plans:()=>plans};
}
const clean=()=>({lastClockAt:null,lastRevealAt:null,
 starts:[],reveals:[],sessions:[]});
test('top-level session getter cannot hide an existing active session after checks',async()=>{
 const state=clean();let records=[active()],reads=0;
 Object.defineProperty(state,'sessions',{enumerable:true,configurable:true,
  get(){reads++;return reads<3?records:[]},
  set(value){records=value;}});
 const f=fixture(state);
 await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.plans(),0);
 assert.equal(records.length,1);
});
test('top-level quota history getters cannot reset daily session accounting',async()=>{
 for(const field of ['starts','reveals']){
  const state=clean();let reads=0;
  Object.defineProperty(state,field,{enumerable:true,configurable:true,
   get(){reads++;return []},set(value){}});
  const f=fixture(state);
  await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
  assert.equal(reads,0);
  assert.equal(f.plans(),0);
 }
});
test('top-level clock getters cannot bypass server monotonicity checks',async()=>{
 for(const field of ['lastClockAt','lastRevealAt']){
  const state=clean();let reads=0;
  Object.defineProperty(state,field,{enumerable:true,get(){
   reads++;return at-1000;
  }});
  const f=fixture(state);
  await assert.rejects(f.start(),e=>e.code==='storage_unavailable');
  assert.equal(reads,0);
  assert.equal(f.plans(),0);
 }
});
test('ordinary own-data account histories retain existing session rules',async()=>{
 const blocked=clean();blocked.sessions=[active()];
 await assert.rejects(fixture(blocked).start(),e=>e.code==='active_session_exists');
 const cleanState=clean();const allowed=fixture(cleanState);
 assert.equal((await allowed.start()).status,'started');
 assert.equal(allowed.plans(),1);
});
