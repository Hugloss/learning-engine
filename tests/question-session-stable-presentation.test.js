'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function registry(packet){
 return {present:()=>packet,assess:()=>({status:'correct'})};
}
test('a changing private question getter cannot substitute text after first view',()=>{
 let reads=0;
 const packet={get prompt(){reads++;return reads===1?
  'Safe question':'PRIVATE ANSWER';},
  skillIds:['reading'],responseSpec:{kind:'numeric'}};
 const session=QuestionSession.create(registry(packet),{
  mode:'train',refs:[ref]});
 assert.equal(session.current().question.prompt,'Safe question');
 assert.equal(session.current().question.prompt,'Safe question');
 assert.equal(reads,1);
});
test('mutating a returned packet cannot alter the saved learner question',()=>{
 const packet={prompt:'Read first',skillIds:['reading'],
  responseSpec:{kind:'single-choice',options:[
   {id:'option-one',label:'One'},{id:'option-two',label:'Two'}]}};
 const session=QuestionSession.create(registry(packet),{
  mode:'train',refs:[ref]});
 const first=session.current();
 first.question.prompt='PRIVATE';
 first.question.ref.id='wrong-item';
 first.question.skillIds[0]='fabricated';
 first.question.responseSpec.options[0].label='PRIVATE';
 packet.prompt='ALSO PRIVATE';
 packet.skillIds[0]='also-fabricated';
 packet.responseSpec.options[0].label='ALSO PRIVATE';
 const second=session.current().question;
 assert.equal(second.prompt,'Read first');
 assert.equal(second.ref.id,'question-one');
 assert.deepEqual(second.skillIds,['reading']);
 assert.equal(second.responseSpec.options[0].label,'One');
});
test('invalid first presentation stays retryable without caching its failure',()=>{
 const packet={prompt:'',skillIds:['reading'],
  responseSpec:{kind:'numeric'}};
 const session=QuestionSession.create(registry(packet),{
  mode:'train',refs:[ref]});
 assert.throws(()=>session.current(),/Invalid question presentation/);
 packet.prompt='Fixed question';
 assert.equal(session.current().question.prompt,'Fixed question');
 packet.prompt='PRIVATE';
 assert.equal(session.current().question.prompt,'Fixed question');
});
test('answered status changes without allowing the underlying question to change',()=>{
 const packet={prompt:'Safe question',skillIds:['reading'],
  responseSpec:{kind:'numeric'}};
 const session=QuestionSession.create(registry(packet),{
  mode:'test',refs:[ref]});
 assert.equal(session.current().answered,false);
 session.answer(42);
 packet.prompt='Another question';
 assert.equal(session.current().answered,true);
 assert.equal(session.current().question.prompt,'Safe question');
 assert.equal(session.next(),null);
 assert.equal(session.finish().correct,1);
});
