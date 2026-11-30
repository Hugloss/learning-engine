'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Public=require('../src/public-question-v1');

function harness({sessions=[1],instances=[2,3],invalidSessionToken=false}={}){
 const text=fs.readFileSync(path.resolve(__dirname,
  '../src/protected-delivery-v1.js'),'utf8');
 const counters={session:0,instance:0,presented:0};
 const sandbox={module:{exports:{}},Buffer,structuredClone,
  require:id=>{
   if(id==='node:crypto')return {
    randomBytes:size=>{
     if(size===32){
      const fill=sessions[Math.min(counters.session++,sessions.length-1)];
      return Buffer.alloc(invalidSessionToken?16:32,fill);
     }
     if(size===24){
      const fill=instances[Math.min(counters.instance++,instances.length-1)];
      return Buffer.alloc(24,fill);
     }
     return Buffer.alloc(16,9);
    },
    randomInt:n=>n-1
   };
   if(id==='./public-question-v1')return Public;
   throw Error('Unexpected protected test import');
  }
 };
 vm.runInNewContext(text,sandbox,{filename:'protected-delivery-v1.js'});
 const Delivery=sandbox.module.exports;
 let now=1_000_000;
 const bank={
  async plan({bankId,requestedCount}){return Array.from(
   {length:requestedCount},(_,i)=>({
    bankId,id:'item-'+(i+1),revision:1
   }));},
  async present({ref,instanceId}){
   counters.presented++;
   return {ref,instanceId,prompt:'Synthetic numeric question?',
    responseSpec:{kind:'numeric'}};
  },
  async grade(){return {status:'correct'};}
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank,store:Delivery.createInMemoryStore(),now:()=>now,
  allowInMemoryForTests:true
 });
 return {gate,counters,context:{token:'synthetic'},
  advance:ms=>{now+=ms}};
}

test('a numeric question instance can never reuse an old instance ID',async()=>{
 const f=harness({instances:[2,2,3]});
 const started=await f.gate.createSession({context:f.context,
  bankId:'physics',requestedCount:2});
 const first=await f.gate.nextQuestion({context:f.context,
  sessionId:started.sessionId});
 assert.equal((await f.gate.submitAnswer({context:f.context,
  sessionId:started.sessionId,instanceId:first.question.instanceId,
  response:'3'})).status,'recorded');
 f.advance(30000);
 await assert.rejects(f.gate.nextQuestion({context:f.context,
  sessionId:started.sessionId}),e=>e.code==='unsafe_public_projection');
 assert.equal(f.counters.presented,1);
 assert.equal((await f.gate.summary({context:f.context,
  sessionId:started.sessionId})).progress.issued,1);
 const second=await f.gate.nextQuestion({context:f.context,
  sessionId:started.sessionId});
 assert.notEqual(second.question.instanceId,first.question.instanceId);
 await assert.rejects(f.gate.submitAnswer({context:f.context,
  sessionId:started.sessionId,instanceId:first.question.instanceId,
  response:'3'}),e=>e.code==='question_not_active');
 await f.gate.submitAnswer({context:f.context,
  sessionId:started.sessionId,instanceId:second.question.instanceId,
  response:'3'});
 assert.equal((await f.gate.summary({context:f.context,
  sessionId:started.sessionId})).status,'completed');
});

test('recycled session tokens cannot alias a completed account session',async()=>{
 const f=harness({sessions:[1,1,2]});
 const first=await f.gate.createSession({context:f.context,
  bankId:'physics',requestedCount:1});
 const question=await f.gate.nextQuestion({context:f.context,
  sessionId:first.sessionId});
 await f.gate.submitAnswer({context:f.context,sessionId:first.sessionId,
  instanceId:question.question.instanceId,response:'3'});
 await assert.rejects(f.gate.createSession({context:f.context,
  bankId:'physics',requestedCount:1}),e=>e.code==='service_unavailable');
 const next=await f.gate.createSession({context:f.context,
  bankId:'physics',requestedCount:1});
 assert.notEqual(first.sessionId,next.sessionId);
});

test('invalid session-token length fails before allocating a session',async()=>{
 const f=harness({invalidSessionToken:true});
 await assert.rejects(f.gate.createSession({context:f.context,
  bankId:'physics',requestedCount:1}),e=>e.code==='service_unavailable');
 assert.equal(f.counters.presented,0);
});
