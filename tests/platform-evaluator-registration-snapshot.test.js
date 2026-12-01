'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(){return {
 ref,prompt:'Synthetic custom grading',skillIds:['reading'],
 reviewStatus:'reviewed',
 responseSpec:{kind:'synthetic-eval'},
 assessmentSpec:{kind:'synthetic-eval'}
};}
function setup(evaluator){
 const registry=QuestionPlatform.createRegistry();
 registry.registerEvaluator('synthetic-eval',evaluator);
 registry.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>question()});
 return registry;
}
test('mutating a registered grader method does not rewrite assessment outcomes',()=>{
 let called=0;
 const source={id:'original-grader',revision:1,
  validate(){},grade(){called++;return {status:'incorrect'}}};
 const registry=setup(source);
 source.grade=()=>({status:'correct'});
 source.id='forged-grader';source.revision=99;
 const assessed=registry.assessDetailed(ref,42);
 assert.equal(assessed.status,'incorrect');
 assert.deepEqual(assessed.evaluator,{id:'original-grader',revision:1,source:'plugin'});
 assert.equal(called,1);
});
test('mutating a registered validator does not change authoring decisions',()=>{
 const source={validate(){},grade(){return {status:'incorrect'}}};
 const registry=QuestionPlatform.createRegistry();
 registry.registerEvaluator('synthetic-eval',source);
 source.validate=()=>{throw Error('replacement validator must not run')};
 registry.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>question()});
 assert.equal(registry.assess(ref,42).status,'incorrect');
});
test('registered evaluator methods retain their original receiver',()=>{
 const evaluator={id:'context-evaluator',revision:2,
  label:'incorrect',validate(){assert.equal(this.label,'incorrect')},
  grade(){return {status:this.label}}};
 const registry=setup(evaluator);
 assert.equal(registry.assess(ref,42).status,'incorrect');
});
