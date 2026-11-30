'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Public=require('../src/public-question-v1');

test('protected delivery refuses previously issued opaque answer IDs',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,
  '../src/protected-delivery-v1.js'),'utf8');
 const fills=[2,3,2,4,5,6];
 let choice=0,instance=0,clock=1_000_000;
 const sandbox={module:{exports:{}},Buffer,structuredClone,
  require:id=>{
   if(id==='node:crypto')return {
    randomBytes:size=>size===32?Buffer.alloc(32,1):
     size===24?Buffer.alloc(24,++instance):
     Buffer.alloc(16,fills[choice++]),
    randomInt:n=>n-1
   };
   if(id==='./public-question-v1')return Public;
   throw Error('Unexpected test import');
  }
 };
 vm.runInNewContext(source,sandbox,{filename:'protected-delivery-v1.js'});
 const Delivery=sandbox.module.exports;
 const bank={
  async plan({bankId}){return [
   {bankId,id:'question-one',revision:1},
   {bankId,id:'question-two',revision:1}
  ];},
  async present({ref,instanceId}){return {
   ref,instanceId,prompt:'Synthetic question?',
   responseSpec:{kind:'single-choice',options:[
    {id:'canonical-a',label:'First'},{id:'canonical-b',label:'Second'}
   ]}
  };},
  async grade(){return {status:'correct'};}
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank,store:Delivery.createInMemoryStore(),
  now:()=>clock,allowInMemoryForTests:true
 });
 const context={token:'synthetic'};
 const start=await gate.createSession({context,bankId:'physics',
  requestedCount:2});
 const first=await gate.nextQuestion({context,sessionId:start.sessionId});
 const oldIds=new Set(first.question.responseSpec.options.map(x=>x.id));
 await gate.submitAnswer({context,sessionId:start.sessionId,
  instanceId:first.question.instanceId,
  response:first.question.responseSpec.options[0].id});
 clock+=30000;
 await assert.rejects(gate.nextQuestion({context,sessionId:start.sessionId}),
  e=>e.code==='unsafe_public_projection');
 const progress=await gate.summary({context,sessionId:start.sessionId});
 assert.equal(progress.progress.issued,1);
 assert.equal(progress.progress.answered,1);
 const second=await gate.nextQuestion({context,sessionId:start.sessionId});
 assert.equal(second.status,'question');
 assert.ok(second.question.responseSpec.options.every(x=>!oldIds.has(x.id)));
 await gate.submitAnswer({context,sessionId:start.sessionId,
  instanceId:second.question.instanceId,
  response:second.question.responseSpec.options[0].id});
 assert.equal((await gate.summary({context,sessionId:start.sessionId})).status,
  'completed');
});
