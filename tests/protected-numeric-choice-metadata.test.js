'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
const options=()=>[{id:'option-one',label:'One'},{id:'option-two',label:'Two'}];
async function fixture(responseSpec){
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>({prompt:'Synthetic question',responseSpec}),
   grade:async()=>({status:'correct'})},
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const session=await gate.createSession({context,bankId:'physics',requestedCount:1});
 return ()=>gate.nextQuestion({context,sessionId:session.sessionId});
}
test('numeric questions reject concealed answer-choice inventories and counts',async()=>{
 for(const responseSpec of [
  {kind:'numeric',options:options()},
  {kind:'numeric',selectionCount:1},
  {kind:'numeric',options:[],selectionCount:1}
 ]){
  const issue=await fixture(responseSpec);
  await assert.rejects(issue(),e=>e.code==='unsafe_public_projection');
 }
});
test('numeric projection rejects accessor-backed choice metadata without invoking it',async()=>{
 for(const name of ['options','selectionCount']){
  const spec={kind:'numeric'};let reads=0;
  Object.defineProperty(spec,name,{get(){reads++;return name==='options'?options():1;}});
  const issue=await fixture(spec);
  await assert.rejects(issue(),e=>e.code==='unsafe_public_projection');
  assert.equal(reads,0);
 }
});
test('selection counts are exclusive to multi-select even with ordinary choice options',async()=>{
 for(const kind of ['single-choice','ordering']){
  const issue=await fixture({kind,options:options(),selectionCount:1});
  await assert.rejects(issue(),e=>e.code==='unsafe_public_projection');
 }
});
test('valid plain numeric and multi-select responses stay compatible',async()=>{
 const numeric=await fixture({kind:'numeric'});
 assert.deepEqual((await numeric()).question.responseSpec,{kind:'numeric'});
 const multi=await fixture({kind:'multi-select',selectionCount:1,options:options()});
 const output=(await multi()).question.responseSpec;
 assert.equal(output.kind,'multi-select');
 assert.equal(output.selectionCount,1);
 assert.equal(output.options.length,2);
});
