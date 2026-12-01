'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
async function fixture(options){
 let presented=0;
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>{presented++;return {
    prompt:'Choose a correct answer.',
    responseSpec:{kind:'single-choice',options}
   }},
   grade:async()=>({status:'correct'})
  },
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const session=await gate.createSession({context,bankId:'physics',requestedCount:1});
 const issue=()=>gate.nextQuestion({context,sessionId:session.sessionId});
 return {issue,presented:()=>presented};
}
const ordinary=()=>[{id:'option-one',label:'One'},
 {id:'option-two',label:'Two'}];
test('getter-backed private options cannot become protected learner choices',async()=>{
 const options=ordinary();
 let reads=0;
 Object.defineProperty(options,0,{configurable:true,get(){
  reads++;return {id:'unlisted',label:'Substituted answer'};
 }});
 const f=await fixture(options);
 await assert.rejects(f.issue(),e=>e.code==='unsafe_public_projection');
 assert.equal(reads,0,'must not call getter-backed option arrays');
 assert.equal(f.presented(),1);
 Object.defineProperty(options,0,{configurable:true,writable:true,
  value:{id:'option-one',label:'One'}});
 const retry=await f.issue();
 assert.equal(retry.status,'question');
 assert.equal(retry.question.responseSpec.options.length,2);
 assert.equal(JSON.stringify(retry).includes('unlisted'),false);
});
test('normal physical options still ignore private custom iterators',async()=>{
 const options=ordinary();let iterated=0;
 options[Symbol.iterator]=function*(){
  iterated++;yield {id:'unlisted',label:'Substituted answer'};
 };
 const f=await fixture(options);
 const next=await f.issue();
 assert.equal(next.status,'question');
 assert.equal(iterated,0);
 assert.deepEqual(next.question.responseSpec.options.map(row=>row.label).sort(),
  ['One','Two']);
});
