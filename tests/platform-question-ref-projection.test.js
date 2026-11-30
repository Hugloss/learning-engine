'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const bankId='synthetic';
const ref=id=>({bankId,id,revision:1});
function question(id='question-one'){
 return {ref:ref(id),prompt:'Synthetic question',skillIds:['reading'],
  responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42}};
}
function register(q){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId,revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 return engine;
}
test('bank reference getters cannot insert answer data in public question refs',()=>{
 const q=question(),engine=register(q);
 let reads=0;
 Object.defineProperty(q,'ref',{configurable:true,enumerable:true,
  get(){reads++;return reads%2?ref('question-one'):
   {...ref('question-one'),privateAnswer:'NEVER_SHOW'};}
 });
 for(const operation of [
  ()=>engine.listQuestionRefs(bankId),
  ()=>engine.present(ref('question-one'))
 ])assert.throws(operation,/Question missing reference/);
 assert.equal(reads,0,'dynamic source locator must not be invoked');
});
test('public projection contains only authorized question reference fields',()=>{
 const engine=register(question());
 const refs=engine.listQuestionRefs(bankId);
 assert.deepEqual(refs,[ref('question-one')]);
 assert.deepEqual(engine.present(ref('question-one')).ref,ref('question-one'));
 assert.throws(()=>engine.present({...ref('question-one'),
  privateAnswer:'unsafe'}),/Invalid question reference/);
});
test('a custom evaluator cannot retarget detailed evidence identity during grading',()=>{
 const q=question(),engine=QuestionPlatform.createRegistry();
 q.responseSpec={kind:'synthetic-grade'};
 q.assessmentSpec={kind:'synthetic-grade'};
 engine.registerEvaluator('synthetic-grade',{
  validate:()=>{},
  grade(question){
   question.ref.id='different-question';
   return {status:'correct'};
  }
 });
 engine.register({describe:()=>({bankId,revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 const result=engine.assessDetailed(ref('question-one'),'yes');
 assert.deepEqual(result.questionRef,ref('question-one'));
 assert.equal(result.status,'correct');
});
test('valid authored numeric questions continue using the same assessment behavior',()=>{
 const engine=register(question());
 assert.equal(engine.assess(ref('question-one'),42).status,'correct');
 assert.equal(engine.assess(ref('question-one'),41).status,'incorrect');
});
