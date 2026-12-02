'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const sessionId='S'.repeat(43),instanceId='I'.repeat(32);
const refs=[{bankId:'physics',id:'question-one',revision:1}];
const choiceA='choice-'+'a'.repeat(32);
const choiceB='choice-'+'b'.repeat(32);
function fixture({numeric=false,mutate=()=>{}}={}){
 const responseSpec=numeric?{kind:'numeric'}:{
  kind:'single-choice',options:[
   {id:choiceA,label:'First'},{id:choiceB,label:'Second'}
  ]
 };
 const packet={schemaVersion:'learning-protected-question.v1',
  sessionId,instanceId,prompt:'Synthetic question?',responseSpec,media:[]};
 const current={ref:{...refs[0]},instanceId,packet,answered:false,invalidSubmissions:0,
  optionMap:numeric?null:{[choiceA]:'option-a',[choiceB]:'option-b'}};
 const session={id:sessionId,phase:'active',mode:'train',
  expiresAt:1100000,refs,issued:1,answered:0,current,
  counts:{correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0},
  issuedChoiceIds:numeric?[]:[choiceA,choiceB],
  issuedInstanceIds:[instanceId]};
 mutate({packet,current,session});
 const state={lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],
  sessions:[session]};
 const store={capabilities:{atomicAccountTransactions:true,
  durableAcrossRestarts:true,sharedAcrossWorkers:true},
  async transact(_key,run){return run(state);}};
 let graded=0,lastAnswer,lastRef;
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank:{async plan(){throw Error('Not needed for resume');},
   async present(){throw Error('Not needed for resume');},
   async grade({answer,ref}){
    graded++;lastAnswer=answer;lastRef=ref;return {status:'correct'};
   }},
  store,now:()=>1000000
 });
 return {gate,packet,current,state,grades:()=>graded,
  lastAnswer:()=>lastAnswer,lastRef:()=>lastRef,request:{context:{},sessionId}};
}
test('a valid persisted protected packet can be resumed without private metadata',async()=>{
 for(const numeric of [false,true]){
  const f=fixture({numeric});
  const resumed=await f.gate.nextQuestion(f.request);
  assert.equal(resumed.resumed,true);
  assert.equal(resumed.question.instanceId,instanceId);
  assert.equal(resumed.question.prompt,'Synthetic question?');
  assert.equal('ref' in resumed.question,false);
 }
});
test('persisted answers or assessment keys can never leak on resume',async()=>{
 const f=fixture({mutate:({packet})=>{
  packet.assessmentSpec={correctOptionId:'secret-answer'};
 }});
 await assert.rejects(f.gate.nextQuestion(f.request),
  error=>error.code==='storage_unavailable');
});
test('cross-session or stale instance identities are refused',async()=>{
 for(const mutate of [
  ({packet})=>{packet.sessionId='different';},
  ({packet})=>{packet.instanceId='different';},
  ({current})=>{current.ref.id='other-question';},
  ({session})=>{session.issued=0;}
 ]){
  const f=fixture({mutate});
  await assert.rejects(f.gate.nextQuestion(f.request),
   error=>error.code==='storage_unavailable');
 }
});
test('persisted private option mapping must exactly match public choices',async()=>{
 for(const mutate of [
  ({current})=>{delete current.optionMap[choiceA];},
  ({current})=>{current.optionMap[choiceA]='';},
  ({current})=>{current.optionMap[choiceA]=42;},
  ({current})=>{current.optionMap['choice-'+'c'.repeat(32)]='option-c';},
  ({current})=>{current.optionMap=null;}
 ]){
  const f=fixture({mutate});
  await assert.rejects(f.gate.nextQuestion(f.request),
   error=>error.code==='storage_unavailable');
 }
});
test('numeric resumption cannot acquire an invented private option map',async()=>{
 const f=fixture({numeric:true,mutate:({current})=>{
  current.optionMap={[choiceA]:'option-a'};
 }});
 await assert.rejects(f.gate.nextQuestion(f.request),
  error=>error.code==='storage_unavailable');
});

test('resumed choices must map to distinct private canonical option IDs',async()=>{
 const f=fixture({mutate:({current})=>{
  current.optionMap[choiceB]='option-a';
 }});
 await assert.rejects(f.gate.nextQuestion(f.request),
  error=>error.code==='storage_unavailable');
});
test('resumed choices must appear in persisted issued-ID history',async()=>{
 for(const mutate of [
  ({session})=>{session.issuedChoiceIds=[];},
  ({session})=>{session.issuedChoiceIds=[choiceA];}
 ]){
  const f=fixture({mutate});
  await assert.rejects(f.gate.nextQuestion(f.request),
   error=>error.code==='storage_unavailable');
 }
});
test('historical sessions without optional issued-choice history can resume',async()=>{
 const f=fixture({mutate:({session})=>{
  delete session.issuedChoiceIds;
 }});
 const result=await f.gate.nextQuestion(f.request);
 assert.equal(result.status,'question');
 assert.equal(result.resumed,true);
});

test('answer submission revalidates persisted protected packet and mapping',async()=>{
 for(const mutate of [
  ({packet})=>{packet.assessmentSpec={correctOptionId:'secret'};},
  ({packet})=>{packet.sessionId='wrong-session';},
  ({packet})=>{packet.instanceId='wrong-instance';},
  ({current})=>{current.ref.id='forged-ref';},
  ({current})=>{current.optionMap[choiceB]='option-a';},
  ({current})=>{delete current.optionMap[choiceA];},
  ({session})=>{session.issuedChoiceIds=[choiceA];},
  ({session})=>{session.issuedInstanceIds=[];}
 ]){
  const f=fixture({mutate});
  await assert.rejects(()=>f.gate.submitAnswer({...f.request,instanceId,
   response:choiceA}),e=>e.code==='storage_unavailable');
  assert.equal(f.grades(),0,'invalid packet reached the private grader');
  assert.equal(f.current.answered,false);
  assert.equal(f.state.sessions[0].answered,0);
 }
});
test('valid persisted question can be submitted without first calling resume',async()=>{
 for(const [numeric,response] of [[false,choiceA],[true,42]]){
  const f=fixture({numeric});
  const res=await f.gate.submitAnswer({...f.request,instanceId,response});
  assert.equal(res.status,'recorded');
  assert.equal(res.feedback.status,'correct');
  assert.equal(f.grades(),1);
  assert.equal(f.state.sessions[0].phase,'completed');
 }
});


test('persisted invalid-attempt counters cannot weaken answer budgets',async()=>{
 for(const mutate of [
  ({current})=>{current.invalidSubmissions=-1;},
  ({current})=>{current.invalidSubmissions=0.5;},
  ({current})=>{current.invalidSubmissions=Number.NaN;},
  ({current})=>{current.invalidSubmissions=11;},
  ({current})=>{delete current.invalidSubmissions;},
  ({current})=>{current.invalidSubmissions=null;}
 ]){
  const f=fixture({mutate});
  await assert.rejects(()=>f.gate.nextQuestion(f.request),
   e=>e.code==='storage_unavailable');
  await assert.rejects(()=>f.gate.submitAnswer({...f.request,instanceId,
   response:choiceA}),e=>e.code==='storage_unavailable');
  assert.equal(f.grades(),0);
  assert.equal(f.state.sessions[0].answered,0);
 }
});
test('legacy issued-ID history omission cannot permit malformed instance IDs',async()=>{
 const f=fixture({mutate:({packet,current,session})=>{
  current.instanceId='short';
  packet.instanceId='short';
  delete session.issuedInstanceIds;
 }});
 await assert.rejects(()=>f.gate.nextQuestion(f.request),
  e=>e.code==='storage_unavailable');
});

test('validated persisted option getter cannot retarget private grading',async()=>{
 let reads=0;
 const f=fixture({mutate:({current})=>{
  Object.defineProperty(current.optionMap,choiceA,{enumerable:true,
   configurable:true,get(){
    reads++;return reads===1?'option-a':'option-b';
   }});
 }});
 const resumed=await f.gate.nextQuestion(f.request);
 assert.equal(resumed.resumed,true);
 const stored=f.state.sessions[0].current;
 assert.notStrictEqual(stored,f.current);
 assert.equal(Object.getOwnPropertyDescriptor(stored.optionMap,choiceA)
  .value,'option-a','the stored map is replaced by a plain owned snapshot');
 const recorded=await f.gate.submitAnswer({...f.request,instanceId,
  response:choiceA});
 assert.equal(recorded.status,'recorded');
 assert.equal(f.lastAnswer(),'option-a');
 assert.equal(reads,1,'only the original validated getter was invoked');
 assert.equal(f.grades(),1);
});

test('validated persisted reference getter cannot retarget private grading',async()=>{
 let reads=0;
 const f=fixture({mutate:({current})=>{
  Object.defineProperty(current.ref,'id',{enumerable:true,
   configurable:true,get(){
    reads++;return reads<=2?'question-one':'question-other';
   }});
 }});
 // The stored-plan compatibility pass and active-packet validation each
 // capture one semantic ID, then freeze the grading authority to that ID.
 const resumed=await f.gate.nextQuestion(f.request);
 assert.equal(resumed.resumed,true);
 const stored=f.state.sessions[0].current;
 assert.notStrictEqual(stored,f.current);
 assert.equal(Object.getOwnPropertyDescriptor(stored.ref,'id').value,
  'question-one','a stored private reference getter must not survive validation');
 const grade=await f.gate.submitAnswer({...f.request,instanceId,
  response:choiceA});
 assert.equal(grade.status,'recorded');
 assert.equal(f.lastAnswer(),'option-a');
 assert.deepEqual(f.lastRef(),refs[0]);
 assert.equal(f.grades(),1);
 assert.equal(reads,2,'only admission and active packet may read original getter');
});
