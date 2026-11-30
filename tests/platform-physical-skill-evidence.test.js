'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(skills){
 return {ref,prompt:'Synthetic question',skillIds:skills,
  responseSpec:{kind:'numeric'},reviewStatus:'reviewed',
  assessmentSpec:{kind:'numeric-exact',expected:42}};
}
function register(skills){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>question(skills)});
 return engine;
}
test('injected skill iterator cannot forge a different public/evidence skill',()=>{
 const skills=['actual-skill'];let iterated=0;
 skills[Symbol.iterator]=function*(){
  iterated++;yield 'fabricated-mastery';
 };
 const engine=register(skills);
 assert.deepEqual(engine.present(ref).skillIds,['actual-skill']);
 assert.deepEqual(engine.assessDetailed(ref,42).evidence.skillIds,
  ['actual-skill']);
 assert.equal(iterated,0);
});
test('authored skill array methods cannot validate an invalid physical skill',()=>{
 const invalid=['Invalid Skill!'];
 invalid.every=()=>true;
 assert.throws(()=>register(invalid),/Invalid question text or skills/);
});
test('sparse physical skill lists fail even with a complete forged iterator',()=>{
 const sparse=[,];sparse[Symbol.iterator]=function*(){yield 'reading'};
 assert.throws(()=>register(sparse),/Invalid question text or skills/);
});
test('changing custom grader cannot rewrite already captured evidence skills',()=>{
 const skills=['actual-skill'];
 const engine=QuestionPlatform.createRegistry();
 engine.registerEvaluator('synthetic-grade',{
  validate:()=>{},
  grade(q){q.skillIds[0]='fabricated-mastery';return {status:'correct'};}
 });
 const q=question(skills);q.responseSpec={kind:'synthetic-grade'};
 q.assessmentSpec={kind:'synthetic-grade'};
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 const result=engine.assessDetailed(ref,'synthetic-answer');
 assert.deepEqual(result.evidence.skillIds,['actual-skill']);
});
