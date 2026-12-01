'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession,Assessment}=require('../index');
const original=()=>({bankId:'synthetic',id:'question-one',revision:1});
function question(){return {
 prompt:'Synthetic question',skillIds:['skill-one'],
 responseSpec:{kind:'numeric'}
};}
test('fallback assessor cannot retarget the recorded session question',()=>{
 let called=0;
 const registry={
  present:()=>question(),
  assess(ref){
   called++;
   ref.id='question-two';
   ref.bankId='other-bank';
   return {status:'correct'};
  }
 };
 const session=QuestionSession.create(registry,{
  mode:'train',refs:[original()],sessionId:'snapshot-test'
 });
 assert.equal(session.answer(42).accepted,true);
 assert.equal(called,1);
 assert.deepEqual(session.snapshot().refs,[original()]);
 assert.deepEqual(session.finish().outcomes[0].ref,original());
});
test('failed assessor mutations cannot poison a retry',()=>{
 let calls=0;
 const registry={present:()=>question(),assess(ref){
  calls++;
  if(calls===1){ref.id='wrong-item';throw Error('Temporary assessor failure');}
  assert.deepEqual(ref,original());
  return {status:'correct'};
 }};
 const session=QuestionSession.create(registry,{mode:'train',refs:[original()]});
 assert.throws(()=>session.answer(42),/Temporary assessor failure/);
 assert.equal(session.current().question.ref.id,'question-one');
 assert.equal(session.answer(42).accepted,true);
 assert.deepEqual(session.finish().outcomes[0].ref,original());
});
test('detailed assessment receives a detached question locator too',()=>{
 const registry={
  present:()=>question(),
  assess(){throw Error('Fallback should not run');},
  assessDetailed(ref){
   // Any injected mutation must not affect evidence/session identity.
   ref.id='unrelated';
   return {
    schemaVersion:'learning-assessment.v1',
    status:'correct',outcome:'completed',
    questionRef:original(),assessmentRef:original(),
    evaluator:{id:'numeric',revision:1,source:'deterministic'},
    evaluation:{level:'correct',criteria:[]},
    evidence:{skillIds:['skill-one'],reviewStatus:'reviewed'}
   };
  }
 };
 const session=QuestionSession.create(registry,{mode:'test',refs:[original()]});
 assert.deepEqual(session.answer(42),{accepted:true,feedback:null});
 const done=session.finish();
 assert.deepEqual(done.outcomes[0].ref,original());
 assert.deepEqual(done.assessments[0].questionRef,original());
});

test('a detailed grade cannot change after validation through a private serializer',()=>{
 const ref=original(),source={
  ref,responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['skill-one'],reviewStatus:'reviewed'
 };
 const originalGrade=Assessment.fromEvaluator(source,{status:'correct'},
  {id:'numeric',revision:1});
 const substituted=Assessment.fromEvaluator(source,{status:'incorrect'},
  {id:'numeric',revision:1});
 Object.defineProperty(originalGrade,'toJSON',{
  value:()=>substituted,enumerable:false,configurable:true
 });
 const registry={present:()=>question(),
  assessDetailed:()=>originalGrade,assess:()=>({status:'correct'})};
 const session=QuestionSession.create(registry,{mode:'train',refs:[ref]});
 assert.throws(()=>session.answer(42),/Invalid assessment evidence snapshot/);
 assert.equal(session.snapshot().answered,0);
 delete originalGrade.toJSON;
 const retry=session.answer(42);
 assert.equal(retry.feedback.status,'correct');
 assert.equal(session.finish().correct,1);
});
