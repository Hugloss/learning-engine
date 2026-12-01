'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const session=assess=>QuestionSession.create({
 present:()=>({prompt:'Read first',skillIds:['reading'],
  responseSpec:{kind:'numeric'}}),assess
},{mode:'train',refs:[ref]});
test('fallback assessor cannot forge a correct status through an own getter',()=>{
 let reads=0;
 const round=session(()=>Object.defineProperty({},'status',{get(){
  reads++;return 'correct';
 }}));
 assert.throws(()=>round.answer(42),/Invalid question assessment result/);
 assert.equal(reads,0);
 assert.equal(round.snapshot().answered,0);
});
test('inherited grader status and array-shaped status do not count',()=>{
 const inherited=Object.create({status:'correct'});
 const a=session(()=>inherited);
 assert.throws(()=>a.answer(42),/Invalid question assessment result/);
 const disguised=[];disguised.status='correct';
 const b=session(()=>disguised);
 assert.throws(()=>b.answer(42),/Invalid question assessment result/);
});
test('ordinary fallback grade is recorded without detailed evidence',()=>{
 const round=session(()=>({status:'incorrect'}));
 assert.equal(round.answer(42).feedback.status,'incorrect');
 const final=round.finish();
 assert.equal(final.incorrect,1);
 assert.equal(final.correct,0);
 assert.equal(final.assessmentSummary.missingDetailed,1);
});
