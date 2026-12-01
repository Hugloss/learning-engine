'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const at=1_000_000;
const sessionId='S'.repeat(43),instanceId='I'.repeat(32);
const refs=[{bankId:'physics',id:'question-one',revision:1},
 {bankId:'physics',id:'question-two',revision:1}];
function session(){
 const current={
  ref:{...refs[0]},instanceId,optionMap:null,invalidSubmissions:0,
  packet:{schemaVersion:'learning-protected-question.v1',
   sessionId,instanceId,prompt:'First question',
   responseSpec:{kind:'numeric'},media:[]},
  answered:false
 };
 return {id:sessionId,phase:'active',mode:'train',expiresAt:at+60000,
  refs,issued:1,answered:0,current,
  issuedChoiceIds:[],issuedInstanceIds:[instanceId],
  counts:{correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0}};
}
function fixture(row){
 let presented=0;
 const state={lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],
  sessions:[row]};
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>[],present:async()=>{
   presented++;return {prompt:'Second question',responseSpec:{kind:'numeric'}};
  },grade:async()=>({status:'correct'})},
  store:{capabilities:{atomicAccountTransactions:true,
   durableAcrossRestarts:true,sharedAcrossWorkers:true},
   transact:async(_key,fn)=>fn(state)},now:()=>at
 });
 return {next:()=>gate.nextQuestion({context:{},sessionId}),
  presented:()=>presented,state};
}
test('changing current answered getter cannot skip an unanswered question',async()=>{
 const row=session();let reads=0;
 Object.defineProperty(row.current,'answered',{enumerable:true,
  configurable:true,get(){reads++;return reads<3?false:true;}});
 const f=fixture(row);
 await assert.rejects(f.next(),e=>e.code==='storage_unavailable');
 assert.equal(reads,0);
 assert.equal(f.presented(),0);
 assert.equal(f.state.sessions[0].answered,0);
});
test('changing current instance or packet getter cannot alter resumed question',async()=>{
 for(const field of ['instanceId','packet']){
  const row=session();let reads=0;
  Object.defineProperty(row.current,field,{enumerable:true,
   configurable:true,get(){reads++;return field==='instanceId'?instanceId:
    {schemaVersion:'learning-protected-question.v1',
     sessionId,instanceId,prompt:'Forged question',
     responseSpec:{kind:'numeric'},media:[]};}});
  const f=fixture(row);
  await assert.rejects(f.next(),e=>e.code==='storage_unavailable');
  assert.equal(reads,0);
  assert.equal(f.presented(),0);
 }
});
test('normal unanswered physical current question still resumes without new release',async()=>{
 const f=fixture(session());
 const result=await f.next();
 assert.equal(result.status,'question');
 assert.equal(result.resumed,true);
 assert.equal(result.progress.issued,1);
 assert.equal(result.progress.answered,0);
 assert.equal(f.presented(),0);
});
