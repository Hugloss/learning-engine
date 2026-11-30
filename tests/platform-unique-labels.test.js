'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');

function question(kind,first,second){
 const ref={bankId:'sample-bank',id:'question-one',revision:1};
 const options=[{id:'option-one',label:first},{id:'option-two',label:second}];
 const assessmentSpec=kind==='single-choice'?
  {kind,correctOptionId:'option-one'}:
  kind==='ordering'?{kind,correctOrder:['option-one','option-two']}:
  {kind,correctOptionIds:['option-one']};
 return {ref,prompt:'Synthetic question?',skillIds:['skill-one'],
  responseSpec:{kind,options,...(kind==='multi-select'?{selectionCount:1}:{})},
  assessmentSpec};
}
function register(q){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'sample-bank',revision:1}),
  listQuestionIds:()=>[q.ref.id],getQuestion:()=>q});
 return engine;
}
test('all built-in choice evaluators reject normalized duplicate labels',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  for(const [first,second] of [
   ['Första svar','första svar'],
   ['Första svar','Första svar'],
   ['Nästa steg','  NÄSTA    STEG ']
  ]){
   assert.throws(()=>register(question(kind,first,second)),
    /Duplicate .*label/);
  }
 }
});

test('distinct options remain valid for all built-in choice evaluators',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  const q=question(kind,'Första svar','Andra svar');
  const engine=register(q);
  assert.equal(engine.resolve(q.ref).ref.id,'question-one');
  assert.equal(engine.present(q.ref).responseSpec.options.length,2);
 }
});
