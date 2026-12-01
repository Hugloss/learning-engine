'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
const options=()=>[{id:'option-one',label:'One'},
 {id:'option-two',label:'Two'},{id:'option-three',label:'Three'}];
async function fixture(responseSpec){
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>({prompt:'Select the correct answer.',responseSpec}),
   grade:async()=>({status:'correct'})},
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const session=await gate.createSession({context,bankId:'physics',requestedCount:1});
 return ()=>gate.nextQuestion({context,sessionId:session.sessionId});
}
test('changing private interaction-kind getter cannot change an approved choice into numeric',async()=>{
 const spec={options:options()};let reads=0;
 Object.defineProperty(spec,'kind',{get(){
  reads++;return reads===1?'single-choice':'numeric';
 }});
 const issue=await fixture(spec);const question=await issue();
 assert.equal(question.question.responseSpec.kind,'single-choice');
 assert.equal(question.question.responseSpec.options.length,3);
 assert.equal(reads,1);
});
test('private choice-inventory getter cannot substitute another set after admission',async()=>{
 const safe=options();let reads=0;
 const spec={kind:'single-choice'};
 Object.defineProperty(spec,'options',{get(){
  reads++;return reads===1?safe:[{id:'forged',label:'Private answer'}];
 }});
 const issue=await fixture(spec);const question=await issue();
 assert.equal(question.question.responseSpec.kind,'single-choice');
 assert.deepEqual(question.question.responseSpec.options.map(o=>o.label).sort(),
  ['One','Three','Two']);
 assert.equal(reads,1);
});
test('multi-select selection count is bound to the reviewed original value',async()=>{
 let reads=0;
 const spec={kind:'multi-select',options:options()};
 Object.defineProperty(spec,'selectionCount',{get(){reads++;return reads===1?1:2;}});
 const issue=await fixture(spec);const question=await issue();
 assert.equal(question.question.responseSpec.selectionCount,1);
 assert.equal(reads,1);
});
test('ordinary numeric presentation remains free-form with no choices',async()=>{
 const issue=await fixture({kind:'numeric'});
 assert.deepEqual((await issue()).question.responseSpec,{kind:'numeric'});
});
