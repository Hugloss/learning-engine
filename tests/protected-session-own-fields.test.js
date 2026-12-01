'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const now=1_000_000;
const counts=()=>({correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0});
function session(){
 return {id:'existing-session',phase:'active',mode:'train',
  expiresAt:now+60000,refs:[{bankId:'physics',id:'question-one',revision:1}],
  current:null,issued:0,answered:0,counts:counts()};
}
function fixture(row){
 let planned=0;
 const state={lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],sessions:[row]};
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>{planned++;return [{
   bankId:'physics',id:'another-question',revision:1}]},
   present:async()=>{},grade:async()=>{}},
  store:{capabilities:{atomicAccountTransactions:true,
   durableAcrossRestarts:true,sharedAcrossWorkers:true},
   transact:async(_key,run)=>run(state)},
  now:()=>now
 });
 const start=()=>gate.createSession({context:{},bankId:'physics',requestedCount:1});
 return {start,state,planned:()=>planned};
}
test('a changing persisted phase getter cannot bypass active-session accounting',async()=>{
 const row=session();let reads=0;
 Object.defineProperty(row,'phase',{enumerable:true,get(){
  reads++;return reads<=3?'active':'completed';
 }});
 const f=fixture(row);
 await assert.rejects(f.start(),error=>error.code==='storage_unavailable');
 assert.equal(reads,0,'never execute a dynamic stored phase getter');
 assert.equal(f.planned(),0,'no second private plan may be created');
 assert.equal(f.state.sessions.length,1);
});
test('a changing persisted session ID getter is rejected before planning',async()=>{
 const row=session();let reads=0;
 Object.defineProperty(row,'id',{enumerable:true,get(){
  reads++;return reads===1?'existing-session':'other-session';
 }});
 const f=fixture(row);
 await assert.rejects(f.start(),error=>error.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.planned(),0);
});
test('an ordinary active stored session still prevents a second start',async()=>{
 const f=fixture(session());
 await assert.rejects(f.start(),error=>error.code==='active_session_exists');
 assert.equal(f.planned(),0);
});
test('ordinary completed compact sessions remain compatible',async()=>{
 const f=fixture({id:'historic-session',phase:'completed',expiresAt:now+60000});
 assert.equal((await f.start()).status,'started');
 assert.equal(f.planned(),1);
});
