'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');

test('ordering and multi-select reject sparse arrays before private grading',async()=>{
 for(const kind of ['ordering','multi-select']){
  let grades=0;
  const ref={bankId:'synthetic',id:'sparse-test',revision:1};
  const sourceOptions=[
   {id:'option-one',label:'One'},
   {id:'option-two',label:'Two'},
   {id:'option-three',label:'Three'}
  ];
  const gate=ProtectedDelivery.createProtectedDelivery({
   authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
   bank:{
    plan:async()=>[ref],
    present:async()=>({prompt:'Synthetic choice question?',
     responseSpec:{kind,options:sourceOptions,
      ...(kind==='multi-select'?{selectionCount:2}:{})}}),
    grade:async()=>{grades++;return {status:'correct'};}
   },
   store:ProtectedDelivery.createInMemoryStore(),
   allowInMemoryForTests:true,now:()=>1_000_000
  });
  const session=await gate.createSession({context:{},
   bankId:'synthetic',requestedCount:1});
  const question=await gate.nextQuestion({context:{},
   sessionId:session.sessionId});
  const ids=question.question.responseSpec.options.map(option=>option.id);
  const sparse=new Array(kind==='ordering'?3:2);
  if(kind==='ordering'){sparse[1]=ids[1];sparse[2]=ids[2];}
  else sparse[1]=ids[1];
  const rejected=await gate.submitAnswer({context:{},
   sessionId:session.sessionId,instanceId:question.question.instanceId,
   response:sparse});
  assert.equal(rejected.status,'invalid_answer');
  assert.equal(grades,0,'sparse answer reached the private grading port');
  const dense=kind==='ordering'?ids:ids.slice(0,2);
  const recorded=await gate.submitAnswer({context:{},
   sessionId:session.sessionId,instanceId:question.question.instanceId,
   response:dense});
  assert.equal(recorded.status,'recorded');
  assert.equal(grades,1);
 }
});
