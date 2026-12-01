'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
async function fixture(kind){
 let grading=0;
 const options=[{id:'one',label:'One'},{id:'two',label:'Two'},
  {id:'three',label:'Three'}];
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>({prompt:'Select the correct order.',
    responseSpec:{kind,options,
     ...(kind==='multi-select'?{selectionCount:2}:{})}}),
   grade:async()=>{grading++;return {status:'correct'};}
  },
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const session=await gate.createSession({context,bankId:'physics',requestedCount:1});
 const item=await gate.nextQuestion({context,sessionId:session.sessionId});
 const answerIds=item.question.responseSpec.options.map(row=>row.id);
 const submit=response=>gate.submitAnswer({context,
  sessionId:session.sessionId,
  instanceId:item.question.instanceId,response});
 return {submit,answerIds,grading:()=>grading};
}
test('ordering and multi-select reject getter-backed answer array slots',async()=>{
 for(const kind of ['ordering','multi-select']){
  const f=await fixture(kind);
  const answers=f.answerIds.slice(0,kind==='ordering'?3:2);
  let reads=0;
  Object.defineProperty(answers,0,{configurable:true,get(){
   reads++;return f.answerIds[0];
  }});
  const result=await f.submit(answers);
  assert.equal(result.status,'invalid_answer');
  assert.equal(reads,0,'untrusted input getter must not run');
  assert.equal(f.grading(),0);
 }
});
test('physical answer slots are accepted after rejected getter input',async()=>{
 for(const kind of ['ordering','multi-select']){
  const f=await fixture(kind);
  const answers=f.answerIds.slice(0,kind==='ordering'?3:2);
  const rejected=[...answers];
  Object.defineProperty(rejected,1,{get(){return answers[1]}});
  assert.equal((await f.submit(rejected)).status,'invalid_answer');
  assert.equal((await f.submit(answers)).status,'recorded');
  assert.equal(f.grading(),1);
 }
});
