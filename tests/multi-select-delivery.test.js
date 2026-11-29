'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery:Delivery}=require('../index');

function fixture(){
 let now=1000000,grades=0,lastCanonical=null;
 const ref={bankId:'minigames',id:'magic-lab-0001',revision:1};
 const bank={
  async plan({requestedCount,bankId}){
   assert.equal(bankId,'minigames');
   return Array.from({length:requestedCount},()=>ref);
  },
  async present({instanceId}){
   return {instanceId,ref,prompt:'Choose two items that match.',
    responseSpec:{kind:'multi-select',selectionCount:2,options:[
     {id:'private-gem',label:'Gem'},
     {id:'private-feather',label:'Feather'},
     {id:'private-wood',label:'Wood'},
     {id:'private-brick',label:'Brick'}
    ]},assessmentSpec:{correctOptionIds:['private-gem','private-feather']}};
  },
  async grade({answer}){
   grades+=1;
   lastCanonical=answer;
   return {status:answer.length===2&&
    new Set(answer).has('private-gem')&&
    new Set(answer).has('private-feather')?'correct':'incorrect'};
  }
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate:async(context)=>{
   if(context.token!=='learner')throw Error('Unauthorized');
   return {tenantId:'school',subjectId:'child'};
  },
  bank,store:Delivery.createInMemoryStore(),now:()=>now,
  allowInMemoryForTests:true
 });
 const context={token:'learner'};
 return {gate,context,stats:()=>({grades,lastCanonical}),advance:ms=>now+=ms};
}
test('protected multi-select exposes only opaque current options and selection count',async()=>{
 const f=fixture();
 const s=await f.gate.createSession({context:f.context,
  bankId:'minigames',requestedCount:1,mode:'test'});
 assert.equal(s.status,'started');
 const packet=await f.gate.nextQuestion({context:f.context,sessionId:s.sessionId});
 assert.equal(packet.status,'question');
 assert.equal(packet.question.responseSpec.kind,'multi-select');
 assert.equal(packet.question.responseSpec.selectionCount,2);
 const wire=JSON.stringify(packet);
 for(const secret of ['private-gem','private-feather','correctOptionIds',
  'assessmentSpec','"ref"'])assert.equal(wire.includes(secret),false,secret);
 assert.equal(packet.question.responseSpec.options.every(x=>
  /^choice-[a-f0-9]{32}$/.test(x.id)),true);
 assert.equal(f.stats().grades,0);
});
test('protected delivery rejects duplicate, short and invalid option IDs before grading',async()=>{
 const f=fixture(),s=await f.gate.createSession({
  context:f.context,bankId:'minigames',requestedCount:1,mode:'train'});
 const p=(await f.gate.nextQuestion({context:f.context,sessionId:s.sessionId})).question;
 for(const response of [[p.responseSpec.options[0].id],
  [p.responseSpec.options[0].id,p.responseSpec.options[0].id],
  [p.responseSpec.options[0].id,'private-gem']]){
  const answer=await f.gate.submitAnswer({context:f.context,
   sessionId:s.sessionId,instanceId:p.instanceId,response});
  assert.equal(answer.status,'invalid_answer');
 }
 assert.equal(f.stats().grades,0);
 const valid=p.responseSpec.options.filter(o=>['Gem','Feather'].includes(o.label))
  .reverse().map(o=>o.id);
 const result=await f.gate.submitAnswer({
  context:f.context,sessionId:s.sessionId,
  instanceId:p.instanceId,response:valid});
 assert.equal(result.status,'recorded');
 assert.equal(result.feedback.status,'correct');
 assert.deepEqual(new Set(f.stats().lastCanonical),
  new Set(['private-gem','private-feather']));
});
test('sealed exam records exact matching set without early feedback',async()=>{
 const f=fixture(),s=await f.gate.createSession({
  context:f.context,bankId:'minigames',requestedCount:1,mode:'test'});
 const p=(await f.gate.nextQuestion({context:f.context,sessionId:s.sessionId})).question;
 const chosen=p.responseSpec.options.filter(o=>['Gem','Feather'].includes(o.label))
  .map(o=>o.id);
 const answer=await f.gate.submitAnswer({context:f.context,
  sessionId:s.sessionId,instanceId:p.instanceId,response:chosen});
 assert.equal(answer.status,'recorded');
 assert.equal(answer.feedback,undefined);
 assert.equal(JSON.stringify(answer).includes('private-gem'),false);
 const summary=await f.gate.summary({context:f.context,sessionId:s.sessionId});
 assert.equal(summary.status,'completed');
 assert.equal(summary.results.correct,1);
 assert.equal(summary.results.incorrect,0);
});
