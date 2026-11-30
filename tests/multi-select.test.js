'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform,QuestionSession,PublicQuestion}=require('../index');

const ref={bankId:'minigames',id:'magic-lab-0001',revision:1};
function question(){
 return {
  ref,prompt:'Synthetic lab: pick the two matching pieces.',
  stimulus:'There are exactly two matching pieces.',skillIds:['classification'],
  reviewStatus:'reviewed',
  responseSpec:{kind:'multi-select',selectionCount:2,options:[
   {id:'private-gem',label:'Gem'},
   {id:'private-feather',label:'Feather'},
   {id:'private-wood',label:'Wood'},
   {id:'private-brick',label:'Brick'}]},
  assessmentSpec:{kind:'multi-select',
   correctOptionIds:['private-gem','private-feather']}
 };
}
function registry(q=question()){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'minigames',revision:1}),
  listQuestionIds:()=>[ref.id],getQuestion:id=>id===ref.id?q:null});
 return engine;
}
test('unordered multi-select assessment is exact but order-insensitive',()=>{
 const engine=registry();
 assert.equal(engine.assess(ref,['private-gem','private-feather']).status,'correct');
 assert.equal(engine.assess(ref,['private-feather','private-gem']).status,'correct');
 assert.equal(engine.assess(ref,['private-gem','private-wood']).status,'incorrect');
 const result=engine.assessDetailed(ref,['private-feather','private-gem']);
 assert.equal(result.evaluation.level,'correct');
 assert.equal(result.evaluator.id,'multi-select');
 assert.equal(result.evaluator.source,'deterministic');
 assert.equal(JSON.stringify(result).includes('private-feather'),false);
});
test('duplicate, short, oversized and unknown responses are invalid',()=>{
 const engine=registry();
 for(const answer of [[],['private-gem'],['private-gem','private-gem'],
  ['private-gem','private-wood','private-brick'],
  ['private-gem','private-unknown'], 'private-gem',null,{}]){
  assert.equal(engine.assess(ref,answer).status,'invalid',String(answer));
 }
});
test('invalid authored selection counts and bad keys fail bank validation',()=>{
 for(const bad of [
  q=>{q.responseSpec.selectionCount=0;},
  q=>{q.responseSpec.selectionCount=4;},
  q=>{q.responseSpec.selectionCount=2.2;},
  q=>{q.assessmentSpec.correctOptionIds=['private-gem'];},
  q=>{q.assessmentSpec.correctOptionIds=['private-gem','private-gem'];},
  q=>{q.assessmentSpec.correctOptionIds=['private-gem','unknown'];},
  q=>{q.responseSpec.options[1].id='private-gem';},
  q=>{q.assessmentSpec.kind='ordering';}
 ]){
  const q=question();bad(q);
  assert.throws(()=>registry(q),/multi-select|Invalid/);
 }
});
test('public and protected packets expose only options and count',()=>{
 const engine=registry(),presented=engine.present(ref,{instanceId:'instance-1'});
 assert.equal(presented.responseSpec.selectionCount,2);
 const publicPacket=PublicQuestion.toPublicQuestion(presented,{sessionId:'s-1'});
 // Direct private/canonical IDs must never be accepted for protected delivery.
 assert.throws(()=>PublicQuestion.toProtectedQuestion(presented,{sessionId:'s-1'}),
  /opaque/);
 const opaque={...presented,responseSpec:{...presented.responseSpec,
  options:presented.responseSpec.options.map((row,index)=>({
   id:'choice-'+(index+1).toString(16).padStart(32,'0'),label:row.label
  }))}};
 const protectedPacket=PublicQuestion.toProtectedQuestion(opaque,{sessionId:'s-1'});
 for(const packet of [publicPacket,protectedPacket]){
  assert.equal(packet.responseSpec.kind,'multi-select');
  assert.equal(packet.responseSpec.selectionCount,2);
  assert.deepEqual(Object.keys(packet.responseSpec),['kind','options','selectionCount']);
  assert.equal(packet.responseSpec.options.length,4);
  const text=JSON.stringify(packet);
  for(const secret of ['correctOptionIds','assessmentSpec',
   'classification'])
   assert.equal(text.includes(secret),false,secret);
 }
 assert.equal(protectedPacket.ref,undefined);
 for(const secret of ['private-gem','private-feather'])
  assert.equal(JSON.stringify(protectedPacket).includes(secret),false);
});
test('public multi-select schema rejects unsafe counts or leaked answer keys',()=>{
 const engine=registry(),p=PublicQuestion.toPublicQuestion(
  engine.present(ref,{instanceId:'safe-1'}),{sessionId:'s-1'});
 for(const malformed of [
  {kind:'multi-select',options:p.responseSpec.options,selectionCount:0},
  {kind:'multi-select',options:p.responseSpec.options,selectionCount:10},
  {kind:'multi-select',options:p.responseSpec.options},
  {...p.responseSpec,correctOptionIds:['private-gem']},
  {kind:'single-choice',options:p.responseSpec.options,selectionCount:2}
 ]){
  assert.throws(()=>PublicQuestion.validatePublicQuestion({
   ...p,responseSpec:malformed}),/answer interaction|selection count/);
 }
});
test('test-mode mini-game assessment remains sealed until completed',()=>{
 const engine=registry(),session=QuestionSession.create(engine,{
  mode:'test',refs:[ref],sessionId:'lab-exam'});
 const current=session.current();
 assert.equal(current.question.responseSpec.selectionCount,2);
 assert.equal(JSON.stringify(current.question).includes('correctOptionIds'),false);
 assert.deepEqual(session.answer(['private-feather','private-gem']),
  {accepted:true,feedback:null});
 session.next();
 const result=session.finish();
 assert.equal(result.correct,1);
 assert.equal(result.assessmentSummary.total,1);
});


test('sparse multi-select responses and authored keys are rejected',()=>{
 const engine=registry();
 for(const response of [[,'private-feather'],['private-gem',,]]){
  assert.equal(engine.assess(ref,response).status,'invalid');
 }
 const authored=question();
 authored.assessmentSpec.correctOptionIds=[,'private-feather'];
 assert.throws(()=>registry(authored),/Invalid multi-select answer definition/);
 assert.equal(engine.assess(ref,['private-gem','private-feather']).status,'correct');
});
