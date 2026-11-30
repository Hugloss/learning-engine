'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(){return {
 ref,prompt:'Safe prompt',stimulus:'Safe situation',skillIds:['reading'],
 responseSpec:{kind:'numeric'},
 assessmentSpec:{kind:'numeric-exact',expected:42}
};}
function register(q){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 return engine;
}
test('changing authored prompt cannot reveal private text after safe validation',()=>{
 const q=question(),engine=register(q);let reads=0;
 Object.defineProperty(q,'prompt',{get(){
  reads++;return reads===1?'Safe prompt':'PRIVATE ANSWER';
 }});
 const visible=engine.present(ref);
 assert.equal(visible.prompt,'Safe prompt');
 assert.equal(reads,1);
 assert.ok(!JSON.stringify(visible).includes('PRIVATE ANSWER'));
});
test('changing situation text is pinned to the validated source value',()=>{
 const q=question(),engine=register(q);let reads=0;
 Object.defineProperty(q,'stimulus',{get(){
  reads++;return reads===1?'Safe situation':'PRIVATE ANSWER';
 }});
 const visible=engine.present(ref);
 assert.equal(visible.stimulus,'Safe situation');
 assert.equal(reads,1);
});
test('custom evaluator cannot change the approved display text after validation',()=>{
 const q=question(),engine=QuestionPlatform.createRegistry();
 q.responseSpec={kind:'synthetic'};
 q.assessmentSpec={kind:'synthetic'};
 let mutate=false;
 engine.registerEvaluator('synthetic',{
  validate(question){if(mutate){
   question.prompt='PRIVATE ANSWER';
   question.stimulus='PRIVATE SITUATION';
   question.skillIds[0]='different-skill';
  }},
  grade:()=>({status:'correct'})
 });
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 mutate=true;
 const visible=engine.present(ref);
 assert.equal(visible.prompt,'Safe prompt');
 assert.equal(visible.stimulus,'Safe situation');
 assert.deepEqual(visible.skillIds,['reading']);
});
test('ordinary numeric question presentation and grading remain compatible',()=>{
 const q=question(),engine=register(q);
 assert.deepEqual(engine.present(ref).skillIds,['reading']);
 assert.equal(engine.present(ref).responseSpec.kind,'numeric');
 assert.equal(engine.assess(ref,42).status,'correct');
});
