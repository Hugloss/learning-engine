'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function bank(prompt){
 return {describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],
  getQuestion:()=>({ref,prompt,skillIds:['reading'],
   responseSpec:{kind:'numeric'},
   assessmentSpec:{kind:'numeric-exact',expected:42}})};
}
function standalone(prompt){
 return QuestionSession.create({
  present:()=>({prompt,skillIds:['reading'],responseSpec:{kind:'numeric'}}),
  assess:()=>({status:'correct'})
 },{mode:'train',refs:[ref]});
}
test('malformed surrogate prompts fail before registry admission',()=>{
 for(const bad of ['Broken \uD800','Broken \uDC00']){
  assert.throws(()=>QuestionPlatform.createRegistry().register(bank(bad)),
   /Invalid question text or skills/);
 }
 const registry=QuestionPlatform.createRegistry();
 registry.register(bank('Familjen 👨‍👩‍👧 lär sig'));
 assert.equal(registry.present(ref).prompt,'Familjen 👨‍👩‍👧 lär sig');
});
test('malformed surrogate prompts cannot be presented or graded',()=>{
 for(const bad of ['Broken \uD800','Broken \uDC00']){
  const session=standalone(bad);
  assert.throws(()=>session.current(),/Invalid question presentation/);
  assert.throws(()=>session.answer(42),/Invalid question presentation/);
  assert.equal(session.snapshot().answered,0);
 }
 assert.equal(standalone('Räkna 🦊').current().question.prompt,'Räkna 🦊');
});

test('malformed surrogate session IDs fail before presenting a question',()=>{
 for(const bad of ['bad-\uD800','bad-\uDC00']){
  assert.throws(()=>QuestionSession.create({
   present:()=>{throw Error('must not present invalid session');},
   assess:()=>({status:'correct'})
  },{mode:'train',refs:[ref],sessionId:bad}),/Invalid session ID/);
 }
 assert.equal(standalone('Räkna 🦊').snapshot().total,1);
});
